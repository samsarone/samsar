import type { Connection } from 'mongoose';

export function createSchema(connection: Connection) {
  const { Schema } = connection.base;

  const couponCodeSchema = new Schema({
    couponCode: String,
    redemptionType: String, // credit or subscription
    redemptionValue: Number,
    redemptionLimit: Number,
    redemptionCount: {type: Number, default: 0},
    redemptionMonths: Number,
    redemptionStartDate: Date,
    redemptionEndDate: Date,
    redemptionActive: Boolean,
    redeemedUsers: [String],

    isPercentRedemption: Boolean,

    redemptionPercentage: Number,
    // Optional ownership/scope metadata for coupon targeting.
    issuedForUserId: String,
    couponScope: String,
    couponSource: String,

  }, { timestamps: true });
  return couponCodeSchema;
}
