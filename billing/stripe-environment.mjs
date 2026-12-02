// Fail before any Stripe request if test/live credentials disagree with deployment policy.
export function stripeEnvironmentReady(environment) {
  const mode=environment.AVELLO_BILLING_ENV || 'sandbox';
  if(!['sandbox','production'].includes(mode))return false;
  if(environment.VERCEL_ENV==='production'&&mode!=='production')return false;
  if(environment.VERCEL_ENV==='preview'&&mode!=='sandbox')return false;
  const expected=mode==='sandbox'?'test':'live';
  return new RegExp(`^(sk|rk)_${expected}_[A-Za-z0-9]+$`).test(environment.STRIPE_SECRET_KEY || '');
}
