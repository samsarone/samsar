import { getUiLocale, formatUiNumber, formatUiDate } from '../../utils/localization.js';
import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { translateText as uiText } from '../../utils/localization.js';
// BillingPanelContent.jsx
import { useEffect, useMemo, useState } from "react";
import axios from "axios";

import { toast } from "react-toastify";
import { FaArrowRight, FaCheck, FaChevronDown, FaCrown, FaExternalLinkAlt, FaPlug, FaTicketAlt, FaWallet } from "react-icons/fa";
import { useLocation } from "react-router-dom";

import { useColorMode } from "../../contexts/ColorMode.jsx";
import { useUser } from "../../contexts/UserContext.jsx";
import { getHeaders } from "../../utils/web.jsx";
import { IS_STANDALONE_DEPLOYMENT } from "../../utils/environment.jsx";
import {
  extractDeploymentProviders,
  fetchDeploymentProviderConfig,
  formatDeploymentProviderLabel,
  normalizeDeploymentProviderKey,
} from "../../utils/deploymentProviders.js";

const PROCESSOR_SERVER = import.meta.env.VITE_PROCESSOR_API;
const numberFormatter = { format: formatUiNumber };

const DEFAULT_PURCHASE_USD = 50;
const MIN_PURCHASE_USD = 1;
const PRICING_DOCS_URL = "https://docs.samsar.one/pricing/";
const rechargeAmountPresets = [10, 25, 50, 100];

const sanitizeWholeDollarInput = (value) =>
  String(value ?? "").replace(/[^\d]/g, "").replace(/^0+(?=\d)/, "");

const normalizeWholeDollarAmount = (value) => {
  const parsed = parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < MIN_PURCHASE_USD) return MIN_PURCHASE_USD;
  return parsed;
};

const formatDateString = (value) => {
  if (!value) return "";
  return formatUiDate(value, { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function BillingPanelContent() {
  const uiLanguage = useUiLanguage();
  const { colorMode } = useColorMode();
  const { user, getUserAPI } = useUser();
  const location = useLocation();
  const isStandaloneDeployment = IS_STANDALONE_DEPLOYMENT;

  const isDark = colorMode === "dark";
  const textColor = isDark ? "text-slate-100" : "text-slate-900";
  const subtleText = isDark ? "text-slate-400" : "text-slate-600";
  const mutedText = isDark ? "text-slate-500" : "text-slate-500";
  const cardBgColor = isDark ? "bg-[#181b24]" : "bg-white";
  const mutedBg = isDark ? "bg-[#151720]" : "bg-slate-50";
  const borderColor = isDark ? "border-[#3a4050]" : "border-slate-200";
  const inputBg = isDark ? "bg-[#080f1f] text-slate-100" : "bg-white text-slate-900";
  const primaryButton = isDark
    ? "border-indigo-400/40 bg-indigo-400/15 text-indigo-100 hover:bg-indigo-400/25"
    : "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100";
  const rechargeButton = isDark
    ? "border border-cyan-400/30 bg-cyan-400/15 text-cyan-50 hover:border-cyan-300/45 hover:bg-cyan-400/25"
    : "border border-cyan-200 bg-cyan-50 text-cyan-900 hover:border-cyan-300 hover:bg-cyan-100";
  const upgradeButton = isDark
    ? "border border-emerald-300/25 bg-emerald-400/12 text-emerald-50 hover:border-emerald-200/40 hover:bg-emerald-400/20"
    : "border border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-emerald-300 hover:bg-emerald-100";
  const secondaryButton = isDark
    ? "border-[#273651] bg-[#151720] text-slate-200 hover:border-indigo-300/60"
    : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300";

  const [creditPurchaseUsd, setCreditPurchaseUsd] = useState(String(DEFAULT_PURCHASE_USD));
  const [couponCode, setCouponCode] = useState("");
  const [isCouponOpen, setIsCouponOpen] = useState(false);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [upgradeError, setUpgradeError] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);
  const [deploymentProviders, setDeploymentProviders] = useState([]);
  const [isLoadingDeploymentProviders, setIsLoadingDeploymentProviders] = useState(false);
  const [deploymentProviderError, setDeploymentProviderError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("setup") === "success") {
      getUserAPI();
    }
  }, [location.search, getUserAPI]);

  useEffect(() => {
    if (!isStandaloneDeployment) return;

    let isCancelled = false;
    setIsLoadingDeploymentProviders(true);
    setDeploymentProviderError("");

    fetchDeploymentProviderConfig(PROCESSOR_SERVER, getHeaders())
      .then((payload) => {
        if (isCancelled) return;
        setDeploymentProviders(extractDeploymentProviders(payload));
      })
      .catch(() => {
        if (isCancelled) return;
        setDeploymentProviderError(uiText("Unable to load enabled providers."));
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoadingDeploymentProviders(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [isStandaloneDeployment]);

  const purchaseAmountUsd = useMemo(
    () => normalizeWholeDollarAmount(creditPurchaseUsd),
    [creditPurchaseUsd]
  );
  const purchaseCreditCount = useMemo(
    () => purchaseAmountUsd * 100,
    [purchaseAmountUsd]
  );
  const currentCredits = numberFormatter.format(user?.generationCredits || 0);
  const nextRefillLabel = user?.isPremiumUser ? formatDateString(user?.nextCreditRefill) : "";
  const enabledProviderRows = useMemo(() => (
    deploymentProviders.map((provider) => ({
      key: normalizeDeploymentProviderKey(provider),
      raw: provider,
      label: formatDeploymentProviderLabel(provider),
    }))
  ), [uiLanguage, deploymentProviders]);

  const allowPopupNavigation = useMemo(() => {
    if (typeof navigator === "undefined") return true;
    const ua = navigator.userAgent || "";
    const platform = navigator.platform || "";
    const isMobileUA = /Android|iPhone|iPad|iPod|Mobi/i.test(ua);
    const isIPadOS = platform === "MacIntel" && navigator.maxTouchPoints > 1;
    return !(isMobileUA || isIPadOS);
  }, []);

  if (isStandaloneDeployment) {
    return (
      <div className={`mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-4 overflow-x-hidden sm:gap-5 ${textColor}`}>
        <div className="flex w-full min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className={`text-xs font-semibold uppercase tracking-[0.22em] ${mutedText}`}>{uiText("Billing")}</p>
            <h2 className="text-2xl font-semibold tracking-normal sm:text-3xl">{uiText("Provider-side credits")}</h2>
          </div>
        </div>

        <section className={`w-full min-w-0 rounded-lg border ${borderColor} ${cardBgColor} p-4 sm:p-6`}>
          <div className="flex min-w-0 gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${borderColor} ${mutedBg}`}>
              <FaWallet className={isDark ? "text-cyan-200" : "text-cyan-600"} />
            </div>
            <div className="min-w-0">
              <h3 className="text-xl font-semibold">{uiText("Credits are charged provider side")}</h3>
              <p className={`mt-2 text-sm ${subtleText}`}>{uiText("Samsar does not manage a total credit balance for this standalone installation. Charges are handled by the configured provider instances.")}</p>
            </div>
          </div>
        </section>

        <section className={`w-full min-w-0 rounded-lg border ${borderColor} ${cardBgColor} p-4 sm:p-6`}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 data-help-target="billing-providers" className="text-lg font-semibold">{uiText("Enabled providers")}</h3>
              <p className={`text-sm ${subtleText}`}>{uiText("Providers configured for this installation.")}</p>
            </div>
            {isLoadingDeploymentProviders && (
              <span className={`text-sm ${mutedText}`}>{uiText("Loading providers...")}</span>
            )}
          </div>

          {deploymentProviderError && (
            <p className="mt-4 text-sm text-red-500">{deploymentProviderError}</p>
          )}

          {!isLoadingDeploymentProviders && enabledProviderRows.length === 0 && !deploymentProviderError ? (
            <div className={`mt-4 rounded-lg border ${borderColor} ${mutedBg} p-4 text-sm ${subtleText}`}>{uiText("No providers are configured for this installation yet.")}</div>
          ) : (
            <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
              {enabledProviderRows.map((provider) => (
                <div key={provider.key} className={`rounded-lg border ${borderColor} ${mutedBg} p-4`}>
                  <div className="flex min-w-0 items-center gap-3">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${borderColor} ${cardBgColor}`}>
                      <FaPlug className={isDark ? "text-emerald-200" : "text-emerald-600"} />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{provider.label}</p>
                      <p className={`truncate text-xs ${mutedText}`}>{provider.raw}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  const openNavigationTarget = (targetWindow, url) => {
    if (targetWindow && !targetWindow.closed) {
      targetWindow.location.href = url;
      targetWindow.focus?.();
      return true;
    }

    window.location.assign(url);
    return false;
  };

  const handleCreditPurchaseChange = (event) => {
    setCreditPurchaseUsd(sanitizeWholeDollarInput(event.target.value));
  };

  const handleCreditPurchaseBlur = () => {
    setCreditPurchaseUsd(String(purchaseAmountUsd));
  };

  const purchaseCreditsForUser = async (amountToPurchase) => {
    const purchaseAmountRequest = parseInt(amountToPurchase, 10);
    if (Number.isNaN(purchaseAmountRequest) || purchaseAmountRequest <= 0) {
      toast.error(uiText("Enter a whole dollar amount first."), { position: "bottom-center" });
      return;
    }

    setIsPurchasing(true);
    let purchaseWindow;
    let navigationHandled = false;
    try {
      purchaseWindow = allowPopupNavigation ? window.open("", "_blank") : null;
      const res = await axios.post(
        `${PROCESSOR_SERVER}/users/purchase_credits`,
        { amount: purchaseAmountRequest },
        getHeaders()
      );
      const { url } = res.data || {};
      if (url) {
        navigationHandled = openNavigationTarget(purchaseWindow, url);
        toast.success(uiText("Redirecting to Stripe checkout..."), { position: "bottom-center" });
      } else {
        toast.error(uiText("Failed to generate payment URL"), { position: "bottom-center" });
      }
    } catch (err) {
      const errorMessage =
        err.response?.data?.error ||
        err.response?.data?.message ||
        uiText("Payment process failed");
      toast.error(errorMessage, { position: "bottom-center" });
    } finally {
      if (purchaseWindow && !navigationHandled && !purchaseWindow.closed) {
        purchaseWindow.close();
      }
      setIsPurchasing(false);
    }
  };

  const requestApplyCreditsCoupon = async () => {
    const trimmedCode = couponCode.trim();
    if (!trimmedCode) return;

    setIsApplyingCoupon(true);
    try {
      await axios.post(
        `${PROCESSOR_SERVER}/users/apply_credits_coupon`,
        { couponCode: trimmedCode },
        getHeaders()
      );
      toast.success(uiText("Coupon applied!"), { position: "bottom-center" });
      setCouponCode("");
      setIsCouponOpen(false);
      await getUserAPI();
    } catch  {
      toast.error(uiText("Failed to apply coupon"), { position: "bottom-center" });
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const handleUpgradePlan = async () => {
    const upgradeWindow = allowPopupNavigation ? window.open("", "_blank") : null;
    let navigationHandled = false;
    try {
      if (!user || !user._id) {
        toast.error(uiText("User not found"));
        if (upgradeWindow && !upgradeWindow.closed) upgradeWindow.close();
        return;
      }

      setIsUpgrading(true);
      setUpgradeError("");
      localStorage.setItem("setShowSetPaymentFlow", "false");

      const { data } = await axios.post(
        `${PROCESSOR_SERVER}/users/upgrade_plan`,
        { email: user.email, plan: "creator" },
        getHeaders()
      );

      if (data?.url) {
        navigationHandled = openNavigationTarget(upgradeWindow, data.url);
      }
    } catch  {
      setUpgradeError(uiText("Failed to upgrade the plan. Please try again."));
      toast.error(uiText("Upgrade failed"));
      if (upgradeWindow && !upgradeWindow.closed) {
        upgradeWindow.close();
      }
    } finally {
      if (upgradeWindow && !navigationHandled && !upgradeWindow.closed) {
        upgradeWindow.close();
      }
      setIsUpgrading(false);
    }
  };

  const handleCancelMembership = async () => {
    setIsCancelling(true);
    try {
      await axios.post(`${PROCESSOR_SERVER}/users/cancel_membership`, {}, getHeaders());
      await getUserAPI();
      toast.success(uiText("Membership canceled!"), { position: "bottom-center" });
    } catch  {
      toast.error(uiText("Failed to cancel membership"), { position: "bottom-center" });
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <div className={`mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-4 overflow-x-hidden sm:gap-5 ${textColor}`}>
      <div className="flex w-full min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className={`text-xs font-semibold uppercase tracking-[0.22em] ${mutedText}`}>{uiText("Billing")}</p>
          <h2 className="text-2xl font-semibold tracking-normal sm:text-3xl">{uiText("Recharge credits")}</h2>
        </div>
        <a
          href={PRICING_DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex min-h-[42px] w-full max-w-full items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition sm:w-auto ${secondaryButton}`}
        >{uiText("View pricing docs")}<FaExternalLinkAlt className="text-xs" />
        </a>
      </div>

      <section className={`w-full min-w-0 overflow-hidden rounded-lg border ${borderColor} ${cardBgColor}`}>
        <div className={`flex min-w-0 flex-col gap-3 border-b ${borderColor} px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6`}>
          <div className="flex min-w-0 items-center gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${borderColor} ${mutedBg}`}>
              <FaWallet className={isDark ? "text-indigo-200" : "text-indigo-600"} />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-semibold">{uiText("Add credits")}</h3>
              <p className={`text-sm ${subtleText}`}>{uiText("Current balance: {value0} credits", { value0: currentCredits })}</p>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-1 sm:items-end">
            <p className={`text-sm ${subtleText}`}>{uiText("$1 = 100 credits")}</p>
            <p className={`flex items-start gap-2 text-sm ${subtleText}`}>
              <FaCheck className="mt-1 shrink-0 text-cyan-500" />
              <span>{uiText("Commercial usage rights for all renders")}</span>
            </p>
          </div>
        </div>

        <div className="grid min-w-0 gap-0 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 p-4 sm:p-6">
            <label className="block">
              <span className="text-sm font-semibold">{uiText("Amount")}</span>
              <div className={`mt-2 flex min-h-[58px] w-full min-w-0 items-center rounded-lg border ${borderColor} ${inputBg}`}>
                <span className={`px-3 text-xl font-semibold sm:px-4 ${subtleText}`}>$</span>
                <input
                  type="text"
                  data-help-target="billing-amount"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={creditPurchaseUsd}
                  onChange={handleCreditPurchaseChange}
                  onBlur={handleCreditPurchaseBlur}
                  aria-label={uiText("Whole dollar credit purchase amount")}
                  className="min-w-0 flex-1 bg-transparent py-3 text-2xl font-semibold outline-none sm:text-3xl"
                />
                <span className={`shrink-0 px-3 text-sm font-semibold sm:px-4 ${subtleText}`}>{uiText("USD")}</span>
              </div>
            </label>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {rechargeAmountPresets.map((preset) => {
                const isSelected = purchaseAmountUsd === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCreditPurchaseUsd(String(preset))}
                    className={`min-h-[42px] w-full rounded-lg border px-3 text-sm font-semibold transition ${
                      isSelected ? primaryButton : secondaryButton
                    }`}
                  >
                    ${preset}
                  </button>
                );
              })}
            </div>
          </div>

          <aside className={`min-w-0 border-t ${borderColor} ${mutedBg} p-4 sm:p-6 lg:border-l lg:border-t-0`}>
            <p className={`text-xs uppercase tracking-[0.18em] ${mutedText}`}>{uiText("Checkout")}</p>
            <p className="mt-2 break-words text-3xl font-semibold sm:text-4xl">{numberFormatter.format(purchaseCreditCount)}</p>
            <p className={`text-sm ${subtleText}`}>{uiText("credits for ${value0}", { value0: numberFormatter.format(purchaseAmountUsd) })}</p>
            <button
              type="button"
              onClick={() => purchaseCreditsForUser(purchaseAmountUsd)}
              disabled={isPurchasing}
              className={`mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${rechargeButton}`}
            >
              {isPurchasing ? uiText("Opening checkout...") : uiText("Recharge now")}
              <FaArrowRight className="text-xs" />
            </button>
          </aside>
        </div>
      </section>

      <section className={`w-full min-w-0 rounded-lg border ${borderColor} ${cardBgColor} p-4 sm:p-6`}>
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${borderColor} ${mutedBg}`}>
              <FaCrown className={isDark ? "text-emerald-200" : "text-emerald-600"} />
            </div>
            <div className="min-w-0">
              <p className={`text-xs font-semibold uppercase tracking-[0.22em] ${mutedText}`}>{uiText("Premium")}</p>
              <h3 className="text-xl font-semibold">{uiText("Creators plan")}</h3>
              <p className={`mt-1 text-sm ${subtleText}`}>{uiText("5,000 credits every month, priority queues, and expanded render storage.")}</p>
            </div>
          </div>
          <span className={`w-fit rounded-full border px-3 py-1 text-xs font-semibold ${
            user?.isPremiumUser
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
              : `${borderColor} ${mutedBg} ${subtleText}`
          }`}>
            {user?.isPremiumUser ? uiText("Active") : uiText("$50/mo")}
          </span>
        </div>

        <div className="mt-5 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_240px]">
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {[
              uiText("5,000 credits monthly"),
              uiText("50GB render storage"),
              uiText("Priority generation queue"),
              uiText("Priority support"),
            ].map((feature) => (
              <li key={feature} className="flex items-start gap-2">
                <FaCheck className="mt-1 shrink-0 text-emerald-500" />
                <span>{feature}</span>
              </li>
            ))}
          </ul>

          <div className="flex min-w-0 flex-col gap-2">
            <button
              type="button"
              onClick={handleUpgradePlan}
              disabled={user?.isPremiumUser || isUpgrading}
              className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${upgradeButton}`}
            >
              {user?.isPremiumUser ? uiText("Premium active") : isUpgrading ? uiText("Opening checkout...") : uiText("Register premium")}
              {!user?.isPremiumUser && <FaArrowRight className="text-xs" />}
            </button>
            {user?.isPremiumUser && nextRefillLabel && (
              <p className={`text-center text-xs ${subtleText}`}>{uiText("Next refill {value0}", { value0: nextRefillLabel })}</p>
            )}
            {user?.isPremiumUser && (
              <button
                type="button"
                onClick={handleCancelMembership}
                disabled={isCancelling}
                className={`min-h-[40px] rounded-lg border px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${secondaryButton}`}
              >
                {isCancelling ? uiText("Cancelling...") : uiText("Cancel membership")}
              </button>
            )}
          </div>
        </div>

        {upgradeError && <p className="mt-4 text-sm text-red-500">{upgradeError}</p>}
      </section>

      <section className={`w-full min-w-0 overflow-hidden rounded-lg border ${borderColor} ${cardBgColor}`}>
        <button
          type="button"
          onClick={() => setIsCouponOpen((prev) => !prev)}
          aria-expanded={isCouponOpen}
          className={`flex min-h-[58px] w-full min-w-0 items-center justify-between gap-3 px-4 py-3 text-left transition sm:px-5 ${
            isDark ? "hover:bg-white/[0.03]" : "hover:bg-slate-50"
          }`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${borderColor} ${mutedBg}`}>
              <FaTicketAlt className={isDark ? "text-cyan-200" : "text-cyan-600"} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{uiText("Have a credit coupon?")}</span>
              <span className={`block truncate text-xs ${subtleText}`}>{uiText("Apply promotional credits.")}</span>
            </span>
          </span>
          <span className={`inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${secondaryButton}`}>
            {isCouponOpen ? uiText("Close") : uiText("Add")}
            <FaChevronDown className={`text-micro transition-transform ${isCouponOpen ? "rotate-180" : ""}`} />
          </span>
        </button>

        {isCouponOpen && (
          <form
            className={`flex min-w-0 flex-col gap-2 border-t ${borderColor} ${mutedBg} p-3 sm:flex-row sm:p-4`}
            onSubmit={(event) => {
              event.preventDefault();
              requestApplyCreditsCoupon();
            }}
          >
            <div className={`flex min-h-[42px] min-w-0 flex-1 items-center gap-2 rounded-lg border px-3 ${borderColor} ${inputBg}`}>
              <input
                type="text"
                placeholder={uiText("Credit coupon code")}
                value={couponCode}
                onChange={(event) => setCouponCode(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-500"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={!couponCode.trim() || isApplyingCoupon}
              className={`min-h-[42px] w-full rounded-lg border px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto ${secondaryButton}`}
            >
              {isApplyingCoupon ? uiText("Applying...") : uiText("Submit")}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
