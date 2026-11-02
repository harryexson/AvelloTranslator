const turns = [
  {who:'AMARA',language:'ENGLISH',listener:'KENJI',target:'SPANISH',code:'es',original:'It’s lovely to finally meet you.',translated:'Es un placer conocerte por fin.',title:'A first hello'},
  {who:'KENJI',language:'SPANISH',listener:'AMARA',target:'ENGLISH',code:'en',original:'Igualmente. ¿Cómo va tu día?',translated:'Likewise. How is your day going?',title:'The conversation comes back'},
  {who:'AMARA',language:'ENGLISH',listener:'KENJI',target:'SPANISH',code:'es',original:'Even better now that we can talk.',translated:'Aún mejor ahora que podemos hablar.',title:'A shared understanding'},
];
const modules = [
  ['One device. Two languages. A conversation that belongs to both of you.','At a café, an airport, or your front desk. Speak in your own language, hear the response in theirs, and keep your attention on the person in front of you.',['Two-way voice translation','Original and translated captions','Manual or automatic language selection'],'ONE SHARED MOMENT'],
  ['A familiar voice. A whole new understanding.','The calling experience is designed to bring interpretation into in-app voice conversations, with telephone-network support dependent on an approved provider.',['Participant language preferences','Separate original and translated audio','Call invitations and captions'],'CONNECTION, HEARD'],
  ['Everyone in the room. Every voice included.','A shared space for teams and communities, with participant language channels and a clear view of who is speaking.',['Host and moderator controls','Individual listening languages','Conference subtitles'],'MANY VOICES, ONE ROOM'],
  ['See the smile. Understand the story.','A video-first experience designed around human connection: visible expressions, translated voices, and captions that help the conversation stay with you.',['One-to-one and small-group layouts','Camera, microphone, and caption controls','Natural turn-taking'],'CONNECTION, SEEN'],
];
let turn = 0;
function showTurn(index) {
  turn = index % turns.length;
  const value = turns[turn];
  document.querySelector('#source-label').textContent = `${value.who} · ${value.language}`;
  document.querySelector('#target-label').textContent = `${value.listener} HEARS · ${value.target}`;
  document.querySelector('#original').textContent = value.original;
  document.querySelector('#original').lang = value.code === 'es' ? 'en' : 'es';
  document.querySelector('#translated').textContent = value.translated;
  document.querySelector('#translated').lang = value.code;
  document.querySelector('#turn-label').textContent = `0${turn + 1} / 03 · ${value.title}`;
}
document.querySelector('#next').addEventListener('click', () => showTurn(turn + 1));
document.querySelector('#replay').addEventListener('click', () => showTurn(0));
const motion = document.querySelector('#motion');
function setPaused(paused) {
  document.documentElement.dataset.paused = String(paused);
  motion.setAttribute('aria-pressed', String(paused));
  motion.textContent = paused ? 'Resume motion' : 'Pause motion';
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
setPaused(reduced.matches);
motion.addEventListener('click', () => setPaused(motion.getAttribute('aria-pressed') !== 'true'));
const tabs = [...document.querySelectorAll('[role=tab]')];
function selectModule(index, focus = false) {
  const [title, description, points, label] = modules[index];
  tabs.forEach((tab, n) => {tab.setAttribute('aria-selected',String(n === index));tab.tabIndex = n === index ? 0 : -1;});
  if (focus) tabs[index].focus();
  document.querySelector('#module-detail').setAttribute('aria-labelledby', tabs[index].id);
  document.querySelector('#module-title').textContent = title;
  document.querySelector('#module-description').textContent = description;
  document.querySelector('#art-label').textContent = label;
  document.querySelector('#module-points').replaceChildren(...points.map(text => {const li = document.createElement('li');li.textContent = text;return li;}));
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectModule(index));
  tab.addEventListener('keydown', event => {
    const next = event.key === 'ArrowRight' ? (index + 1) % 4 : event.key === 'ArrowLeft' ? (index + 3) % 4 : event.key === 'Home' ? 0 : event.key === 'End' ? 3 : null;
    if (next !== null) {event.preventDefault();selectModule(next, true);}
  });
});
