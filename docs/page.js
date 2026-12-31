// Fills the commit line as you scroll, and shares the page from a phone to a computer.
(() => {
  const root = document.documentElement;
  const stages = [...document.querySelectorAll('[data-progress]')];
  const nodes = [...document.querySelectorAll('.node')];
  const repo = document.querySelector('.repo');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let lines = [];

  // Each stage's line can start lower or end sooner than the stage itself.
  function measure() {
    lines = stages.map((el) => {
      const style = getComputedStyle(el.firstElementChild, '::after');
      const drawn = style.display !== 'none' && parseFloat(style.height);
      return drawn ? { top: parseFloat(style.top) || 0, height: drawn } : { top: 0, height: el.offsetHeight };
    });
  }

  function draw() {
    frame = 0;
    // The front sits at 62% of the window, then eases to the bottom edge so the last line can finish.
    const left = root.scrollHeight - innerHeight - scrollY;
    const ending = 1 - Math.min(1, Math.max(0, left / (innerHeight * 0.5)));
    const front = innerHeight * (0.62 + 0.38 * ending);
    // Read every position first, then write, so scrolling never forces extra layout.
    const progress = stages.map((el, i) => {
      const start = el.getBoundingClientRect().top + lines[i].top;
      return Math.min(1, Math.max(0, (front - start) / lines[i].height));
    });
    const reached = nodes.map((el) => el.getBoundingClientRect().top + 10 < front);
    const repoSeen = repo && repo.querySelector('.repo-view').getBoundingClientRect().top < innerHeight * 0.75;
    stages.forEach((el, i) => el.style.setProperty('--p', progress[i].toFixed(4)));
    nodes.forEach((el, i) => el.classList.toggle('on', reached[i]));
    if (repoSeen) repo.classList.add('seen');
  }
  const queue = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const sizes = new ResizeObserver(() => {
    measure();
    queue();
  });

  function setMotion() {
    root.classList.toggle('motion', !reduced.matches);
    if (reduced.matches) {
      removeEventListener('scroll', queue);
      removeEventListener('resize', queue);
      sizes.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      stages.forEach((el) => el.style.removeProperty('--p'));
      return;
    }
    addEventListener('scroll', queue, { passive: true });
    addEventListener('resize', queue);
    stages.forEach((el) => sizes.observe(el));
    measure();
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
