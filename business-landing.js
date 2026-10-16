import { scenarios } from './business/catalog.mjs';
document.querySelectorAll('[data-business-case]').forEach(button => button.addEventListener('click', () => {
  const key = button.dataset.businessCase, scenario = scenarios[key];
  if (!scenario) return;
  document.querySelectorAll('[data-business-case]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  for (const [id, value] of Object.entries({ 'business-case-label':scenario.label,'business-case-title':scenario.title,'business-case-description':scenario.description,'business-sample-original':scenario.prompt,'business-sample-translation':scenario.reply })) document.getElementById(id).textContent = value;
  document.getElementById('business-create-link').href = `business.html?action=signup&usecase=${encodeURIComponent(key)}`;
}));
