// Fills the commit line as you scroll, and shares the page from a phone to a computer.
(() => {
  const root = document.documentElement;
  const stages = [...document.querySelectorAll('[data-progress]')];
  const nodes = [...document.querySelectorAll('.node')];
  const repo = document.querySelector('.repo');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;

  function draw() {
    frame = 0;
    const atEnd = innerHeight + scrollY >= root.scrollHeight - 4;
    const front = atEnd ? innerHeight : innerHeight * 0.62;
    // Read every position first, then write, so scrolling never forces extra layout.
    const progress = stages.map((el) => {
      const { top, height } = el.getBoundingClientRect();
      return Math.min(1, Math.max(0, (front - top) / height));
    });
    const reached = nodes.map((el) => el.getBoundingClientRect().top < front);
    const repoSeen = repo && repo.querySelector('.repo-view').getBoundingClientRect().top < innerHeight * 0.75;
    stages.forEach((el, i) => el.style.setProperty('--p', progress[i].toFixed(4)));
    nodes.forEach((el, i) => el.classList.toggle('on', reached[i]));
    if (repoSeen) repo.classList.add('seen');
  }
  const queue = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  function setMotion() {
    root.classList.toggle('motion', !reduced.matches);
    if (reduced.matches) {
      removeEventListener('scroll', queue);
      removeEventListener('resize', queue);
      cancelAnimationFrame(frame);
      frame = 0;
      stages.forEach((el) => el.style.removeProperty('--p'));
      return;
    }
    addEventListener('scroll', queue, { passive: true });
    addEventListener('resize', queue);
    draw();
  }
  reduced.addEventListener('change', setMotion);
  setMotion();

  const link = document.querySelector('link[rel="canonical"]').href;
  for (const button of document.querySelectorAll('.send')) {
    button.addEventListener('click', async () => {
      try {
        if (navigator.share) {
          await navigator.share({ title: 'CodeSync', url: link });
          return;
        }
        await navigator.clipboard.writeText(link);
        button.textContent = 'Link copied';
      } catch (error) {
        if (error.name !== 'AbortError') button.textContent = link.replace('https://', '');
      }
    });
  }
})();
