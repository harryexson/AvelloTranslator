const subscriptionState = ({ subscription, isActive, now = Date.now() }) => {
  if (!subscription) return 'free';
  if (isActive) return subscription.status === 'trialing' ? 'trialing' : 'active';
  if (subscription.billing_hold || ['past_due', 'unpaid'].includes(subscription.status)) return 'payment_attention';
  if (subscription.status === 'incomplete') return 'verification_pending';
  if (['canceled', 'expired', 'revoked', 'incomplete_expired'].includes(subscription.status) || Date.parse(subscription.period_end) <= now) return 'expired';
  if (Date.parse(subscription.verified_at) <= now - 24 * 60 * 60 * 1000) return 'verification_pending';
  return 'inactive';
};

export function accessStateFor({ account, role, subscription, isActive, canInterpret, speechEnabled, now }) {
  const state = subscriptionState({ subscription, isActive, now });
  return {
    state,
    membership: 'active',
    role,
    canInterpret: Boolean(canInterpret),
    speechEnabled: Boolean(speechEnabled),
    reason: !canInterpret
      ? account?.kind === 'business' && state === 'free' ? 'business_plan_required' : 'plan_or_role_required'
      : !speechEnabled ? 'speech_service_unavailable' : null,
  };
}

export function accountRefreshMessage({ account, role, subscription, access, refresh } = {}) {
  if (!account) return 'No account is selected. Choose an account to check its access.';
  if (refresh?.status === 'checkout_pending') return 'Your business checkout is still processing. Access will remain locked until Stripe confirms the trial or payment.';
  if (refresh?.status === 'checkout_expired') return 'The business checkout expired before completion. Choose a plan to start a new checkout.';
  if (refresh?.status === 'provider_reports_no_active_subscription' && account.kind === 'consumer') return 'No active store subscription was verified. Your Free personal allowance remains available.';
  if (refresh?.status === 'owner_billing_action_required') return 'Your membership is active. Ask the organization owner to refresh billing access.';
  if (access?.state === 'verification_pending') return 'The subscription is awaiting provider verification. Access stays locked until verification completes.';
  if (access?.state === 'payment_attention') return role === 'owner'
    ? 'Payment needs attention. Update the organization billing details to restore access.'
    : 'Your organization’s subscription needs attention. Ask an owner to review billing.';
  if (access?.state === 'expired') return role === 'owner'
    ? 'The subscription has expired. Choose a business plan to restore organization access.'
    : 'Your organization’s subscription has expired. Ask an owner to review the plan.';
  if (access?.state === 'inactive') return role === 'owner'
    ? 'A subscription record exists, but it is not currently verified as active. Review its status in business billing.'
    : 'Your organization has a subscription record that is not currently verified as active. Ask an owner to review billing.';
  if (access?.state === 'trialing') return 'Your organization’s trial is verified and access is active.';
  if (access?.state === 'active') return 'Your subscription is verified and access is active.';
  if (account.kind === 'business' && role === 'owner') return 'Your organization is on the Free plan. Choose a business plan to enable shared conversations.';
  if (account.kind === 'business') return 'Your membership is active, but the organization has no active paid plan. Ask an owner to review billing.';
  if (!access?.canInterpret) return 'Your personal account has no active interpretation allowance.';
  if (!access?.speechEnabled) return 'Your account is active, but the speech service is unavailable right now.';
  return 'Your Free personal access is active.';
}

export function businessAccountGuidance({ account, role, access } = {}) {
  if (!account) return 'No organization is linked to this login. Sign in with the owner account or ask an organization owner to invite this email.';
  if (role === 'owner') {
    if (access?.state === 'payment_attention') return 'You are the organization owner. Review the payment method and subscription in business billing.';
    if (access?.state === 'verification_pending') return 'You are the organization owner. The payment provider is still verifying the subscription; access remains locked until it confirms.';
    if (access?.state === 'expired') return 'You are the organization owner. Choose a business plan in billing to restore organization access.';
    if (access?.state === 'inactive') return 'You are the organization owner. The saved subscription is not currently verified as active; review its status in business billing.';
    if (access?.state === 'free') return 'You are the organization owner. This organization is on the Free plan; choose a business plan to enable shared conversations.';
    return 'You are the organization owner. Manage your team and subscription in business billing.';
  }
  if (role === 'admin') return access?.canInterpret
    ? 'Your organization membership is active. Contact the owner for billing changes.'
    : 'Your membership is active, but organization access is not enabled. Ask the owner to review billing.';
  return access?.canInterpret
    ? 'Your organization membership is active. Contact the owner if you need help with access.'
    : 'Your membership is active, but organization access is not enabled. Ask an owner to review billing.';
}

export function accountStatusLabel({ account, subscription, access } = {}) {
  const state = access?.state || (subscription?.active ? subscription.status === 'trialing' ? 'trialing' : 'active' : subscription ? 'inactive' : 'free');
  return ({
    active: 'Active',
    trialing: 'Trial active',
    free: account?.kind === 'business' ? 'Free plan' : 'Free',
    verification_pending: 'Verification pending',
    payment_attention: 'Payment attention',
    expired: 'Expired',
    inactive: 'Inactive',
  })[state] || 'Access unavailable';
}
