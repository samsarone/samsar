import { isStandaloneEdition } from '../utils/EnvironmentUtils.js';

// Billing state is created after HTTP parsing. Older clients may round-trip
// server responses, so discard stale fields before any route can persist them.
// This is defense in depth. Each calculator still chooses its own work inputs.
const owned = new Set(`
  wordsCount wordCount translationLinesCount translationLineCount billableWords
  billingDurationSeconds billableDurationSeconds billingEstimate billingPreview
  creditEstimate estimatedCredits estimatedCost estimatedCostUsd estimatedPrice estimatedCreditCost
  costEstimate estimatedBilling estimatedTokens estimatedWordCount tokenEstimate estimatedDurationSeconds
  creditCost creditsCost costUsd creditsRequired requiredCredits creditsCalculated
  creditsPerSecond creditsPerDollar creditsPerUsd creditsPerUnit pricingMultiplier
  pricingRateClass pricePerSecond pricePerUnit pricingSnapshot costSource
  expressGenerationPricingRateClass isExternalUserRequest expressGenerationNarrativeReused
  excludedStageKeys billingWaived billingBypassed billingContext creditClaims
  includedInPipeline skipAdmission videoBillingPending videoBillingAPIKeyUsage
  imageBillingPending imageBillingAPIKeyUsage imageBillingPolicy videoBillingDebits
  videoCreditsCharged videoRemainingCredits imageBillingReceipt videoBillingReceipt
  apiKeyUsage imageBillingDebits assistantBillingDebits
  billing billingPolicy videoBillingPolicy billingAdmission billingSnapshot billingAccount
  billingStatus billingVersion billingMode billingScope billingQuote billingOverride
  billingRequestId billingReason hostedAgentBilling postProcessingBilling
  provisionalCredits legacyProvisionalRefund sessionReceipt expressGenerationCreditCharges
  expressGenerationCustomStageResults customAdapterOperationUsage samsarExternalProviderStages
  generationCreditDebitReservations hostedAgentCreditMutations creditOperationMarkers
  creditSource creditsApplied creditsGranted creditsRefunded creditsCharged remainingCredits
  creditsToRefund creditsToCharge totalCredits totalCharged totalDebited totalRefunded
  refundCeilingCredits refundSettlement refundLimit refundTarget netFunded
  skipBilling bypassBilling bypassGenerationCredits shouldBypassGenerationCredits
  waiveCredits skipCreditCheck updateCredits settleIncurredUsage
`.trim().toLowerCase().split(/\s+/));

const purchaseOrGrant = /\/(?:credits\/(?:recharge|grant)|purchase_credits(?:_for_user)?|recharge_credits|enable_autorecharge|auto_recharge\/(?:threshold|settings|trigger))\/?$/i;
const allocation = /^\/(?:api\/)?v1\/customer_sub_accounts\/(?:session|internal_api_key|rotate)\/?$/i;

function removeBillingState(root, path) {
  if (!root || typeof root !== 'object' || Buffer.isBuffer(root)) return false;
  const allowQuantity = purchaseOrGrant.test(path);
  const allowAllocation = allocation.test(path);
  const stack = [root];
  let removed = false;
  while (stack.length) {
    const obj = stack.pop();
    for (const key of Object.keys(obj)) {
      const reserved = key.split(/[.\[\]]/).some(part => {
        const field = part.toLowerCase().replace(/[-_]/g, '');
        return owned.has(field) || (field === 'credits' && !allowQuantity) ||
          (['generationcredits', 'requestedgenerationcredits'].includes(field) && !allowAllocation);
      });
      if (reserved) {
        delete obj[key];
        removed = true;
      } else if (obj[key] && typeof obj[key] === 'object') {
        stack.push(obj[key]);
      }
    }
  }
  return removed;
}

// Hosted funding operations have no role in a self-hosted workspace.
// Managed provider adapters still authenticate against the selected upstream.
const hostedFunding = [
  /^\/(?:payments(?:\/|$)|webhooks\/stripe_payment_webhook\/?$)/i,
  /^\/users\/(?:upgrade_plan|start_free_trial|cancel_membership|purchase_credits|apply_credits_coupon|auto_recharge(?:\/.*)?)\/?$/i,
  /^\/(?:api\/)?v[12]\/(?:external_users\/)?(?:user\/)?(?:credits\/(?:grant|recharge)|recharge_credits|payment_status|enable_autorecharge|auto_recharge\/threshold|utils\/usage_charge)\/?$/i,
];

export function standaloneFundingPolicy(req, res, next) {
  if (isStandaloneEdition() && hostedFunding.some(pattern => pattern.test(req.path))) {
    return res.status(404).json({ code: 'HOSTED_BILLING_UNAVAILABLE' });
  }
  return next();
}

export function discardClientBilling(req, res, next) {
  removeBillingState(req.body, req.path);
  // Express can re-parse the query on each access. Reject ambiguous parameters.
  if (removeBillingState(req.query, req.path)) {
    return res.status(400).json({ code: 'SERVER_MANAGED_BILLING', error: 'Billing is calculated by the server.' });
  }
  return next();
}
