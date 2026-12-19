import { isStandaloneEdition } from '../utils/EnvironmentUtils.js';

// Workers and scheduled jobs can run without the HTTP funding middleware.
export function requireHostedFunding() {
  if (isStandaloneEdition()) {
    throw Object.assign(new Error('Hosted billing is unavailable in standalone mode.'), {
      status: 404, code: 'HOSTED_BILLING_UNAVAILABLE',
    });
  }
}
