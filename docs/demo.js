// Hero demo: submit -> verdict -> commit, looping over three sites.
(() => {
  const demo = document.querySelector('.demo');
  const toggle = document.querySelector('.demo-toggle');
  if (!demo || !toggle) return;

  const part = (name) => demo.querySelector(`[data-demo="${name}"]`);
  let history = [
    ['LeetCode/Easy/0001-two-sum/', 'solution.py'],
    ['CSES/Introductory-Problems/1068-weird-algorithm/', 'solution.cpp'],
  ];
  const scenes = [
    {
      logo: 'leetcode',
      problem: '0146. LRU Cache',
      code: part('code').textContent,
      commit: part('commit').textContent,
      folder: 'LeetCode/Medium/0146-lru-cache/',
      file: 'solution.py',
    },
    {
      logo: 'codeforces',
      problem: '1950A. Stair, Peak, or Neither?',
      code: `int main() {
    int t;
    cin >> t;
    while (t--) {
        int a, b, c;
        cin >> a >> b >> c;
        if (a < b && b < c) puts("STAIR");
        else if (a < b && b > c) puts("PEAK");
        else puts("NONE");
    }
}`,
      commit: 'feat(Codeforces): 1950A. Stair, Peak, or Neither? [800] (C++) - Runtime: 15 ms, Memory: 0 KB',
      folder: 'Codeforces/800/1950A-stair-peak-or-neither/',
      file: 'solution.cpp',
    },
    {
      logo: 'neetcode',
      problem: 'Group Anagrams',
      code: `class Solution:
    def groupAnagrams(self, strs):
        groups = defaultdict(list)
        for word in strs:
            key = "".join(sorted(word))
            groups[key].append(word)
        return list(groups.values())`,
      commit: 'feat(NeetCode): Group Anagrams [Medium] (Python3)',
      folder: 'NeetCode/Medium/group-anagrams/',
      file: 'solution.py',
    },
  ];
  const DOCK = {
    coding: 'Auto-Sync · Push Now',
    checking: 'Checking verdict...',
    syncing: 'Syncing to GitHub...',
    synced: 'Synced · Push Update',
  };
  const PHASES = [
    ['coding', 1500],
    ['checking', 1300],
    ['syncing', 1100],
    ['synced', 3800],
  ];

  function fileRow([folder, name], { isNew = false, updated = false } = {}) {
    const li = document.createElement('li');
    if (isNew) li.className = 'new';
    const dir = document.createElement('span');
    dir.textContent = folder;
    const file = document.createElement('b');
    file.textContent = name;
    li.append(dir, file);
    if (updated) {
      const tag = document.createElement('em');
      tag.textContent = 'updated';
      li.append(tag);
    }
    return li;
  }

  let scene = 0;
  let phase = 3; // The page's markup already shows the finished first scene.
  let timer = 0;
  let userPaused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let onScreen = false;

  function render() {
    const s = scenes[scene];
    const [name] = PHASES[phase];
    demo.dataset.phase = name;
    part('dock').textContent = DOCK[name];
    if (name === 'coding') {
      // On a replay, take this solution back out so it can land again.
      history = history.filter(([folder]) => folder !== s.folder);
      part('logo').src = `assets/logos/${s.logo}.svg`;
      part('problem').textContent = s.problem;
      part('code').textContent = s.code;
      part('files').replaceChildren(...history.slice(0, 5).map((row) => fileRow(row)));
    }
    if (name === 'synced') {
      part('commit').textContent = s.commit;
      part('files').replaceChildren(
        fileRow([s.folder, s.file], { isNew: true }),
        fileRow([s.folder, 'README.md'], { isNew: true }),
        fileRow(['', 'README.md'], { isNew: true, updated: true }),
        ...history.slice(0, 2).map((row) => fileRow(row))
      );
      history = [[s.folder, s.file], ...history].slice(0, 5);
    }
  }

  function step() {
    phase = (phase + 1) % PHASES.length;
    if (phase === 0) scene = (scene + 1) % scenes.length;
    render();
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    if (!userPaused && onScreen && !document.hidden) timer = setTimeout(step, PHASES[phase][1]);
  }

  function labelToggle() {
    toggle.textContent = userPaused ? 'Play demo' : 'Pause demo';
  }

  toggle.addEventListener('click', () => {
    userPaused = !userPaused;
    labelToggle();
    schedule();
  });
  document.addEventListener('visibilitychange', schedule);
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    schedule();
  }).observe(demo);

  history.unshift([scenes[0].folder, scenes[0].file]);
  labelToggle();
  toggle.hidden = false;
})();
