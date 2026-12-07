import mongoose from 'mongoose';
import { getModel } from '@samsar/db';
import { GENERATION_PRICING_MULTIPLIER } from '../consts/pricing/GenerationPricingPolicy.js';

export default getModel(mongoose.connection, 'NarrativeRequest', {
  service: 'processor',
  pricingMultiplier: GENERATION_PRICING_MULTIPLIER,
});
