import { requireHostedFunding } from './HostedFunding.js';
import { requireCredits } from '@samsar/db';
import User from '../schema/User.js';
import Ledger from '../schema/GenerationCreditTransaction.js';
import UserPayment from '../schema/UserPayment.js';
import { mutateWalletOnce, recordCreditOperationOnce } from './WalletMutation.js';

// Checkout webhooks, invoices and auto-recharge share one permanent movement
// ID. If the ledger or receipt fails after the wallet write, retry finishes
// the same movement. Never roll back the wallet's idempotency marker.
export async function applyCreditsOnce({ userId, paymentRecordId, creditsToApply, source, metadata }) {
  requireHostedFunding();
  const amount = requireCredits(creditsToApply);
  const payment = await UserPayment.findOne({ _id: paymentRecordId, userId,
    paymentStatus: 'paid', currency: 'usd', creditsApplied: 0 }).lean();
  if (!payment || !(payment.stripeInvoiceId || payment.paymentIntentId) ||
      !Number.isSafeInteger(payment.amountPaidCents) || payment.amountPaidCents <= 0 ||
      payment.amountPaidCents !== metadata.amountPaidCents ||
      !(metadata.stripeInvoiceId && metadata.stripeInvoiceId === payment.stripeInvoiceId ||
        metadata.paymentIntentId && metadata.paymentIntentId === payment.paymentIntentId)) {
    return { applied: false };
  }
  const operationId = `stripe:${payment.paymentIntentId || payment.stripeInvoiceId}`;
  const account = await mutateWalletOnce({ Model: User, id: userId, operationId, delta: amount });
  await recordCreditOperationOnce(Ledger, operationId, {
    userId, direction: 'credit', amount, source, metadata, balanceAfter: account.generationCredits,
  });
  const result = await UserPayment.updateOne(
    { _id: paymentRecordId, userId, creditsApplied: 0 }, { $set: { creditsApplied: amount } });
  return { applied: result.modifiedCount === 1, creditsApplied: amount };
}

// External purchases use the one-credit-per-cent tariff. Only Stripe's
// settled amount is authoritative, including when the status API runs first.
export function paidExternalCredits(payment, receipt) {
  if (receipt?.status !== 'succeeded' || receipt.mode !== 'payment' ||
      receipt.currency?.toLowerCase() !== 'usd' || payment.currency?.toLowerCase() !== 'usd' ||
      !Number.isSafeInteger(receipt.amountCents) || receipt.amountCents <= 0 ||
      !Number.isSafeInteger(payment.amountCents) || receipt.amountCents > payment.amountCents) return 0;
  if (payment.checkoutSessionId) {
    if (payment.checkoutSessionId !== receipt.checkoutSessionId || receipt.paymentStatus !== 'paid') return 0;
  } else if (!payment.paymentIntentId || payment.paymentIntentId !== receipt.paymentIntentId ||
      receipt.paymentIntentStatus !== 'succeeded') return 0;
  return receipt.amountCents;
}
