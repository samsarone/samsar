import express from 'express';
import {
  setUserData, getUserData, verifyUserSession,
  verifyEmail, requestApplyCreditsCoupon,
  updateUserDetails, startFreeTrial,
  deleteUser, deleteProjects, deleteGenerations,
  getAPIKeysForUser, createAPIKeyForUser, deleteUserAPIKey, deleteAllAPIKeysForUser,
  updateUserAPIKeyLimit,
  updateAppUserPreferences, updateUserPreferredLanguage,
  formatUserClientProfile,
  formatPublicUserProfile,
  bootstrapDockerAdminUser,
} from '../models/User.js';
import { authenticateWithAuthToken, authenticateWithLoginToken, createLoginTokenForUser } from '../models/api/UserAPI.js';
import { formatExternalUserClientProfile } from '../models/external/User.js';

import { generateAuthToken, verifyAuthToken, verifyUserAuthentication } from '../models/Auth.js';
import { getUserCreateDefaults, updateUserCreateDefaults } from '../models/CreateDefaults.js';
import {
  loginUserByEmail, registerUserByEmail, sendForgotPasswordEmail,
  resetUserPassword, updateUserPassword
} from '../models/auth/User.js';

import {
  upgradePlan, purchaseCreditsForUser, cancelSubscription, getUserPaymentHistory
} from '../models/Payment.js';
import UserPayment from '../schema/UserPayment.js';
import { getObjectStreamFromS3 } from '../models/AWS.js';
import { getUserUsageLogs } from '../models/Usage.js';
import {
  checkAndTriggerAutoRecharge,
  createAutoRechargeSetupSession,
  saveAutoRechargeSettings,
  updateAutoRechargeThreshold,
  cancelAutoRecharge,
} from '../models/AutoRecharge.js';
import { getBillingPortalUrl } from '../models/BillingPortal.js';

import {
  GOOGLE_ADMIN_ACCESS_DENIED,
  getGoogleLogin,
  getGoogleLoginWithState,
  loginGoogleClient,
} from '../models/auth/Google.js';
import {
  GOOGLE_OAUTH_FLOW,
  buildBlogGoogleOAuthHandoffRedirect,
  createBlogGoogleOAuthState,
  getBlogGoogleOAuthCallbackUrl,
  verifyGoogleOAuthState,
} from '../models/auth/GoogleOAuthState.js';
import {
  GoogleOAuthHandoffError,
  consumeGoogleOAuthHandoff,
  issueGoogleOAuthHandoff,
} from '../models/auth/GoogleOAuthHandoff.js';
import { sendEnterpriseAdminWelcomeEmail } from '../models/Mailer.js';
import User from '../schema/User.js';
import {
  mergeRuntimeInferenceDeploymentAvailability,
  readDeploymentAvailableModels,
} from '../models/api/DeploymentModelConfig.js';
import {
  buildModelAdapterSettings,
  readModelAdapterPreferences,
  writeModelAdapterPreferences,
} from '../models/api/ModelAdapterPreferences.js';
import {
  isGoogleLoginEnabled,
  isPublicRegistrationEnabled,
  isSetupAdminBootstrapEnabled,
  isStandaloneEdition,
} from '../utils/EnvironmentUtils.js';
import { getAuthCookieDomain } from '../utils/AuthCookie.js';

import('dotenv/config');

const CLIENT_APP = process.env.CLIENT_APP;
const BILLING_PORTAL_URL = getBillingPortalUrl();

const router = express.Router();

function setNoStoreAuthHeaders(res) {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
    'Surrogate-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  });
}

function verifyDockerSetupSecret(req) {
  const expectedSecret = process.env.DOCKER_SETUP_SECRET;
  const providedSecret =
    req.headers['x-docker-setup-secret'] ||
    req.body?.setupSecret ||
    req.query?.setupSecret;

  return Boolean(expectedSecret && providedSecret && providedSecret === expectedSecret);
}

router.post('/verify', async (req, res) => {
  setNoStoreAuthHeaders(res);
  try {
    const userData = await verifyUserSession(req.body);
    res.send(formatUserClientProfile(userData, { authToken: userData?.authToken }));
  } catch (e) {
    res.status(e.statusCode || 400).send({ error: e.message });
  }
});

router.get('/verify_token', async (req, res) => {
  setNoStoreAuthHeaders(res);

  try {
    const authToken = req.query.authToken || req.headers.authorization?.split('Bearer ')[1];
    const loginToken =
      req.query.loginToken ||
      req.headers['x-login-token'] ||
      req.headers['login_token'];

    if (loginToken) {
      const { user, authToken: resolvedAuthToken, actorType } = await authenticateWithLoginToken(loginToken);
      const payload = actorType === 'external'
        ? formatExternalUserClientProfile(user, { authToken: resolvedAuthToken })
        : formatUserClientProfile(user, { authToken: resolvedAuthToken });
      res.send(payload);
      return;
    }

    if (!authToken) {
      return res.status(400).send({ error: 'Missing authToken or loginToken.' });
    }

    const { user, actorType } = await authenticateWithAuthToken(authToken);
    if (actorType === 'external') {
      res.send(formatExternalUserClientProfile(user, { authToken }));
      return;
    }

    res.send(formatUserClientProfile(user));
  } catch (e) {
    const invalidCredentials = ['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(e?.name)
      || ['User not found', 'External user not found', 'Invalid login token', 'authToken is required', 'loginToken is required'].includes(e?.message);
    // Transient database/configuration errors must not tell clients to erase a
    // valid login. Preserve explicit auth failures and their existing contract.
    res.status(e?.statusCode || e?.status || (invalidCredentials ? 400 : 500)).send({ error: e.message });
  }
});

router.get('/profile', async (req, res) => {
  try {
    const session = await getUserData(req.query.fid);
    res.send(formatPublicUserProfile(session));
  } catch (e) {
    res.status(500).send({ error: e.message });
  }
});

async function createDefaultsHandler(req, res) {
  setNoStoreAuthHeaders(res);
  let userId;
  try {
    const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    userId = token && verifyAuthToken(token)?._id;
    if (!userId) throw new Error('Missing user');
  } catch {
    return res.status(401).send({ error: 'Unauthorized', message: 'Unauthorized' });
  }
  try {
    const createDefaults = req.method === 'PUT'
      ? await updateUserCreateDefaults(userId, req.body?.createDefaults)
      : await getUserCreateDefaults(userId);
    return res.send({ createDefaults });
  } catch (error) {
    return res.status(error?.status || 500).send({ error: error.message, message: error.message });
  }
}

router.get('/create_defaults', createDefaultsHandler);
router.put('/create_defaults', createDefaultsHandler);

router.get('/google_login', async (req, res) => {
  setNoStoreAuthHeaders(res);

  try {
    if (!isGoogleLoginEnabled()) {
      return res.status(403).send({ error: 'Google login is disabled for standalone deployments. Use the configured admin account.' });
    }
    const flow = typeof req.query?.flow === 'string'
      ? req.query.flow.trim().toLowerCase()
      : '';
    const loginUrl = flow === GOOGLE_OAUTH_FLOW.BLOG
      ? await getGoogleLoginWithState(createBlogGoogleOAuthState(req.query))
      : await getGoogleLogin(req.query);
    const responseMode = typeof req.query?.responseMode === 'string'
      ? req.query.responseMode.trim().toLowerCase()
      : '';
    if (responseMode === 'redirect') {
      res.redirect(loginUrl);
      return;
    }
    res.json({ loginUrl });
  } catch (e) {
    const status = e?.statusCode || e?.status || 500;
    if (status >= 500) {
      console.error('Failed to generate Google login URL', e);
    }
    res.status(status).send({
      error: e?.message || 'Failed to generate Google login URL',
    });
  }
});

router.get('/google_login_callback', async (req, res) => {
  setNoStoreAuthHeaders(res);
  let decodedState = null;

  try {
    if (!isGoogleLoginEnabled()) {
      return res.status(403).send({ error: 'Google login is disabled for standalone deployments. Use the configured admin account.' });
    }
    const { state, code } = req.query;
    decodedState = verifyGoogleOAuthState(state);
    const isBlogFlow = decodedState.flow === GOOGLE_OAUTH_FLOW.BLOG;

    const { authToken, isNewUser, userId } = await loginGoogleClient({
      code,
      adminLogin: decodedState?.adminLogin === true,
      subscribeToWeeklyNewsletter: decodedState?.subscribeToWeeklyNewsletter,
      issueAuthToken: !isBlogFlow,
    });

    if (isBlogFlow) {
      const handoff = await issueGoogleOAuthHandoff({
        userId,
        nonceHash: decodedState.nonceHash,
        redirect: decodedState.redirect,
        isNewUser,
      });
      res.redirect(buildBlogGoogleOAuthHandoffRedirect(handoff.code));
      return;
    }

    const shouldSetCookie = decodedState.cookieConsent === 'accepted';
    if (shouldSetCookie) {
      const cookieOptions = {
        httpOnly: false,
        secure: true,
        sameSite: 'Lax',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      };
      const cookieDomain = getAuthCookieDomain();
      if (cookieDomain) cookieOptions.domain = cookieDomain;
      res.cookie('authToken', authToken, cookieOptions);
    }

    const originDomain = decodedState.origin || CLIENT_APP || 'https://app.samsar.one';
    const redirectPath = decodedState.redirect || null;
    const safeRedirect =
      typeof redirectPath === 'string' &&
      redirectPath.startsWith('/') &&
      !redirectPath.startsWith('//')
        ? `&redirect=${encodeURIComponent(redirectPath)}`
        : '';
    const newUserParam = isNewUser ? '&newUser=true' : '';

    res.redirect(`${originDomain}/verify?authToken=${authToken}${safeRedirect}${newUserParam}`);
  } catch (e) {
    if (decodedState?.flow === GOOGLE_OAUTH_FLOW.BLOG) {
      const errorRedirect = new URL(getBlogGoogleOAuthCallbackUrl());
      errorRedirect.searchParams.set('error', 'google');
      res.redirect(errorRedirect.toString());
      return;
    }

    if (
      decodedState?.adminLogin === true &&
      e?.code === GOOGLE_ADMIN_ACCESS_DENIED &&
      typeof decodedState?.origin === 'string'
    ) {
      try {
        const errorRedirect = new URL(decodedState.origin);
        if (errorRedirect.protocol === 'https:' || errorRedirect.protocol === 'http:') {
          errorRedirect.pathname = '/';
          errorRedirect.search = '?googleLoginError=admin_access_denied';
          errorRedirect.hash = '';
          res.redirect(errorRedirect.toString());
          return;
        }
      } catch (_) {
        // Fall through to the JSON error response when the requested origin is invalid.
      }
    }

    const status = e?.statusCode || e?.status || 500;
    if (status >= 500) {
      console.error('Google login failed', e);
    }
    res.status(status).send({ error: e?.message || 'Google login failed' });
  }
});

router.post('/google_handoff_exchange', async (req, res) => {
  setNoStoreAuthHeaders(res);

  try {
    const handoff = await consumeGoogleOAuthHandoff({
      code: req.body?.code,
      nonce: req.body?.nonce,
    });
    const user = await User.findById(handoff.userId);
    if (!user) {
      throw new GoogleOAuthHandoffError();
    }

    const authToken = generateAuthToken(user._id.toString());
    res.send({
      authToken,
      email: user.email,
      displayName: user.displayName,
      username: user.username,
      pfpUrl: user.pfpUrl,
      redirect: handoff.redirect,
      newUser: handoff.isNewUser,
    });
  } catch (e) {
    const status = e?.statusCode || e?.status || 500;
    if (status >= 500) {
      console.error('Google login handoff exchange failed', e);
    }
    res.status(status).send({
      error: status < 500
        ? 'Google login handoff is invalid or has expired.'
        : 'Google login handoff could not be completed.',
    });
  }
});

router.post('/login', async (req, res) => {
  try {
    const session = await loginUserByEmail(req.body);
    res.send(session);
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/docker_setup_admin', async (req, res) => {
  if (!isSetupAdminBootstrapEnabled()) {
    return res.status(404).send({ error: 'Not found' });
  }
  if (!verifyDockerSetupSecret(req)) {
    return res.status(403).send({ error: 'Invalid Docker setup secret.' });
  }

  try {
    const user = await bootstrapDockerAdminUser(req.body || {});
    let welcomeEmail = { skipped: true };

    if (process.env.SAMSAR_MAIL_CONFIGURED === 'true') {
      try {
        welcomeEmail = await sendEnterpriseAdminWelcomeEmail({
          adminEmail: user.email,
          organizationName: req.body?.organizationName,
        });
      } catch (mailError) {
        console.error('Failed to send standalone admin welcome email:', mailError);
        welcomeEmail = {
          sent: false,
          error: mailError?.message || 'Unable to send welcome email.',
        };
      }
    }

    const { loginToken, expiresInSeconds, expiresAt } = createLoginTokenForUser(user._id.toString());
    const loginUrl = `${CLIENT_APP}/verify?loginToken=${encodeURIComponent(loginToken)}`;

    res.send({
      user: formatUserClientProfile(user),
      loginToken,
      expiresInSeconds,
      expiresAt,
      loginUrl,
      welcomeEmail,
    });
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/register', async (req, res) => {
  try {
    if (!isPublicRegistrationEnabled()) {
      return res.status(403).send({ error: 'Registration is disabled for standalone deployments. Use the admin account configured in setup.' });
    }
    
    const session = await registerUserByEmail(req.body);
    res.send(session);
  } catch (e) {
    res.status(400).send({ error: e.message, message: e.message });
  }
});

async function getUserIdOrReject(req, res) {
  const userId = await verifyUserAuthentication(req.headers);


  if (!userId) res.status(401).send("Unauthorized");
  return userId;
}

async function getStandaloneAdminUserOrReject(req, res) {
  if (!isStandaloneEdition()) {
    res.status(404).send({ error: 'Not found' });
    return null;
  }

  let userId;
  try {
    userId = await verifyUserAuthentication(req.headers);
  } catch {
    res.status(401).send({ error: 'Unauthorized' });
    return null;
  }
  if (!userId) {
    if (!res.headersSent) {
      res.status(401).send({ error: 'Unauthorized' });
    }
    return null;
  }

  const user = await User.findById(userId).select({ isAdminUser: 1 }).lean();
  if (!user?.isAdminUser) {
    res.status(403).send({ error: 'Standalone administrator access is required.' });
    return null;
  }
  return user;
}

function getModelAdapterAvailability() {
  const deploymentAvailableModels = readDeploymentAvailableModels() || {};
  return mergeRuntimeInferenceDeploymentAvailability({
    providers: Array.isArray(deploymentAvailableModels.providers)
      ? deploymentAvailableModels.providers
      : [],
    models: Array.isArray(deploymentAvailableModels.models)
      ? deploymentAvailableModels.models
      : [],
    actions: Array.isArray(deploymentAvailableModels.actions)
      ? deploymentAvailableModels.actions
      : [],
    modelProviders: deploymentAvailableModels.modelProviders || {},
    modelProviderPriority: deploymentAvailableModels.modelProviderPriority || {},
    defaultModelProviderPriority:
      deploymentAvailableModels.defaultModelProviderPriority || {},
    providerKeyTypes: deploymentAvailableModels.providerKeyTypes || {},
    providerEndpointTypes: deploymentAvailableModels.providerEndpointTypes || {},
    audio: deploymentAvailableModels.audio || null,
  });
}

router.get('/model_adapters', async (req, res) => {
  try {
    const adminUser = await getStandaloneAdminUserOrReject(req, res);
    if (!adminUser) return;

    const availability = getModelAdapterAvailability();
    const preferences = readModelAdapterPreferences();
    res.send(buildModelAdapterSettings(availability, preferences));
  } catch (error) {
    res.status(error?.status || 500).send({
      error: error?.message || 'Unable to load model adapter preferences.',
    });
  }
});

router.put('/model_adapters', async (req, res) => {
  try {
    const adminUser = await getStandaloneAdminUserOrReject(req, res);
    if (!adminUser) return;

    const availability = getModelAdapterAvailability();
    const { settings } = writeModelAdapterPreferences(
      req.body?.modelProviderPriority,
      availability,
    );
    res.send(settings);
  } catch (error) {
    res.status(error?.status || 500).send({
      error: error?.message || 'Unable to save model adapter preferences.',
    });
  }
});

router.post('/upgrade_plan', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const session = await upgradePlan(userId, req.body);
    res.send(session);
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/purchase_credits', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const session = await purchaseCreditsForUser(userId, req.body);
    res.send(session);
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/cancel_membership', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const session = await cancelSubscription(userId);
    res.send(session);
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/auto_recharge/settings', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const result = await saveAutoRechargeSettings(userId, req.body || {});
    res.send(result);
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/auto_recharge/threshold', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const result = await updateAutoRechargeThreshold(userId, req.body || {});
    res.send(result);
  } catch (e) {
    const statusCode = e?.statusCode || e?.status;
    const message =
      e?.code === 'AUTO_RECHARGE_DISABLED'
        ? `Auto-recharge is not enabled. Please visit ${BILLING_PORTAL_URL} to enable auto-recharge.`
        : e?.message;
    res.status(statusCode || 400).send({ error: message || 'Unable to update auto-recharge threshold.' });
  }
});

router.post('/auto_recharge/start_setup', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const session = await createAutoRechargeSetupSession(userId, req.body || {});
    res.send({ url: session.url });
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/auto_recharge/trigger', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const result = await checkAndTriggerAutoRecharge(userId, req.body || {});
    res.send(result);
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/auto_recharge/cancel', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const result = await cancelAutoRecharge(userId);
    res.send(result);
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.get('/billing/history', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const payments = await getUserPaymentHistory(userId, { limit: req.query.limit });
    res.send({ payments });
  } catch (e) {
    res.status(500).send({ error: 'Unable to fetch billing history' });
  }
});

router.get('/billing/receipt/:paymentId', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;

    const payment = await UserPayment.findOne({
      _id: req.params.paymentId,
      userId,
    }).lean();

    if (!payment) {
      return res.status(404).send({ error: 'Receipt not found' });
    }

    if (payment.receiptS3Key && payment.receiptS3Bucket) {
      const stream = await getObjectStreamFromS3({
        bucketName: payment.receiptS3Bucket,
        key: payment.receiptS3Key,
      });

      const fileName = payment.stripeInvoiceNumber
        ? `receipt-${payment.stripeInvoiceNumber}.pdf`
        : `receipt-${payment.stripeInvoiceId || payment._id}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

      if (stream && typeof stream.pipe === 'function') {
        stream.on('error', (err) => {
          console.error('Receipt stream error:', err.message);
          res.status(500).end();
        });
        return stream.pipe(res);
      }

      return res.send(stream);
    }

    const receiptUrl = payment.receiptUrl || payment.invoicePdfUrl || payment.hostedInvoiceUrl;
    if (!receiptUrl) {
      return res.status(404).send({ error: 'Receipt not available' });
    }

    return res.redirect(receiptUrl);
  } catch (e) {
    console.error('Failed to fetch receipt:', e.message);
    return res.status(500).send({ error: 'Unable to fetch receipt' });
  }
});

router.get('/usage/logs', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;

    const { page, pageSize, limit } = req.query;
    const usage = await getUserUsageLogs(userId, { page, pageSize: pageSize ?? limit });

    res.send(usage);
  } catch (e) {
    res.status(500).send({ error: 'Unable to fetch usage logs' });
  }
});

router.post('/verify_email', async (req, res) => {
  try {
    const session = await verifyEmail(req.body);
    res.send(session);
  } catch (e) {
    res.status(400).send({ message: "Error verifying email" });
  }
});

router.post('/apply_credits_coupon', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const userData = await requestApplyCreditsCoupon(userId, req.body);
    res.send(userData);
  } catch (e) {
    res.status(400).send({ message: "Error applying coupon" });
  }
});

router.post('/update', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const session = await updateUserDetails(userId, req.body);
    res.send(formatUserClientProfile(session));
  } catch (e) {
    res.status(e.status || 400).send({ error: e.message });
  }
});

router.post('/update_user', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const { preferredLanguage } = req.body || {};
    const session = await updateUserPreferredLanguage(userId, preferredLanguage);
    res.send({ preferredLanguage: session.preferredLanguage });
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/delete_user', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    await deleteUser(userId);
    res.send({});
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/delete_projects', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    await deleteProjects(userId);
    res.send({});
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/delete_generations', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    await deleteGenerations(userId);
    res.send({});
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.post('/forgot_password', async (req, res) => {
  setNoStoreAuthHeaders(res);
  try {
    const session = await sendForgotPasswordEmail(req.body);
    res.send(session);
  } catch (e) {
    res.status(400).send({ error: e.message });
  }
});

router.use('/api_keys', (_req, res, next) => {
  setNoStoreAuthHeaders(res);
  next();
});

router.get('/api_keys', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const apiKeys = await getAPIKeysForUser(userId);
    res.send({ apiKeys });
  } catch (e) {
    res.status(500).send({ error: 'Could not manage API keys.' });
  }
});

router.post('/api_keys', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const { expiresAt = null } = req.body || {};
    const created = await createAPIKeyForUser(userId, expiresAt, req.body || {});
    res.send(created);
  } catch (e) {
    res.status(e.status || 500).send({ error: e.status && e.status < 500 ? e.message : 'Could not manage API keys.' });
  }
});

router.patch('/api_keys/:keyId/limit', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const apiKey = await updateUserAPIKeyLimit(userId, req.params.keyId, req.body || {});
    res.send({ apiKey });
  } catch (e) {
    res.status(e.status || 500).send({ error: e.status && e.status < 500 ? e.message : 'Could not manage API keys.' });
  }
});

router.put('/api_keys/:keyId', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const apiKey = await updateUserAPIKeyLimit(userId, req.params.keyId, req.body || {});
    res.send({ apiKey });
  } catch (e) {
    res.status(e.status || 500).send({ error: e.status && e.status < 500 ? e.message : 'Could not manage API keys.' });
  }
});

router.delete('/api_keys/:keyId', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    await deleteUserAPIKey(userId, req.params.keyId);
    res.send({ success: true });
  } catch (e) {
    res.status(500).send({ error: 'Could not manage API keys.' });
  }
});

router.delete('/api_keys', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    await deleteAllAPIKeysForUser(userId);
    res.send({ success: true });
  } catch (e) {
    res.status(500).send({ error: 'Could not manage API keys.' });
  }
});

router.post('/start_free_trial', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const userData = await startFreeTrial(userId);
    res.send(userData);
  } catch (e) {
    res.status(500).send({ error: e.message });
  }
});

router.post('/update_preferences', async (req, res) => {
  try {
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const userData = await updateAppUserPreferences(userId, req.body);
    res.send(userData);
  } catch (e) {
    res.status(500).send({ error: e.message });
  }
});

router.post('/submit_reset_password', async (req, res) => {
  const { email, code, password } = req.body;
  if (!email || !code || !password) {
    return res.status(400).send({ error: 'Email, code, and password are required' });
  }

  try {
    const result = await resetUserPassword(req.body);
    res.send(result);
  } catch (e) {
    res.status(500).send({ error: 'Failed to reset password' });
  }
});

router.post('/update_password', async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const userId = await getUserIdOrReject(req, res);
    if (!userId) return;
    const result = await updateUserPassword(userId, { currentPassword, newPassword });
    res.send(result);
  } catch (e) {
    res.status(500).send({ error: 'Failed to update password' });
  }
});

export default router;
