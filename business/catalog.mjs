export const scenarios = {
  hospitality: { label: 'Hotels & hospitality', title: 'A warmer welcome, in their language.', description: 'Help guests check in, find their way, and feel at home.', prompt: 'Welcome. Do you have a reservation?', reply: 'Bienvenido. ¿Tiene una reserva?' },
  retail: { label: 'Shops & services', title: 'Help customers find what they need.', description: 'Explain services, answer questions, and make the next step clear.', prompt: 'Hello. What can we help you find today?', reply: 'Hola. ¿Qué podemos ayudarle a encontrar hoy?' },
  healthcare: { label: 'Reception & care', title: 'Make the first conversation easier.', description: 'Welcome visitors and help with directions and appointment check-in. Use a qualified interpreter for clinical decisions.', prompt: 'Which language would you prefer for check-in?', reply: '¿Qué idioma prefiere para registrarse?' },
  community: { label: 'Community & public services', title: 'Make your front desk more welcoming.', description: 'Help residents understand where to go and which service to ask for.', prompt: 'Welcome. Which service are you looking for?', reply: 'Bienvenido. ¿Qué servicio está buscando?' },
  education: { label: 'Schools & campuses', title: 'Bring families into the conversation.', description: 'Welcome parents, students, and international visitors at reception.', prompt: 'Hello. Are you here for an appointment?', reply: 'Hola. ¿Tiene una cita?' },
  workplace: { label: 'Workplaces', title: 'Start every visit on the same page.', description: 'Greet new colleagues, contractors, and visitors with a clear first conversation.', prompt: 'Welcome. Who are you here to meet?', reply: 'Bienvenido. ¿Con quién viene a reunirse?' },
};
export const languageCodes = ['en','es','fr','it','de','pt','nl','zh','ja','ko','ar','hi','vi','th','tr','el','pl','ru','uk','he','id','sv','no','da','fi','af','hy','az','be','bs','bg','ca','hr','cs','et','gl','hu','is','kn','kk','lv','lt','mk','ms','mr','mi','ne','fa','ro','rw','sr','sk','sl','so','sw','tl','ta','tum','ur','cy','ig','am','ny','yo','zu'];
export function activeBusinessEntitlement(customer, entitlementId, now = Date.now(), allowSandbox = false) {
  const subscriber = customer?.subscriber;
  const entitlement = subscriber?.entitlements?.[entitlementId];
  if (!entitlement || !entitlement.product_identifier) return { active: false };
  const expires = entitlement.expires_date ? Date.parse(entitlement.expires_date) : NaN;
  const subscription = subscriber.subscriptions?.[entitlement.product_identifier];
  // Business is a recurring subscription: an absent/invalid expiry is not a grant.
  if (!Number.isFinite(expires) || expires <= now || !subscription || subscription.refunded_at || (subscription.is_sandbox && !allowSandbox) || !['app_store','play_store'].includes(subscription.store)) return { active: false };
  return { active: true, expiresAt: entitlement.expires_date, store: subscription.store, renews: !subscription.unsubscribe_detected_at };
}
