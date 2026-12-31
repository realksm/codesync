<img src="docs/assets/img/icon128.png" width="80" height="80" alt="CodeSync icon" />

# CodeSync

**Every accepted solution, committed to GitHub.**

CodeSync is a free Chrome extension for 10 coding sites. When your solution is accepted, it commits your code, stats and notes to a GitHub repository you own.

**[Download the latest release](https://github.com/realksm/codesync/releases/latest)** · [See the website](https://realksm.github.io/codesync/) · [How to install](#install)

<img src="docs/assets/img/dock-synced.png" width="560" alt="A CodeSync message on a problem page saying the solution was synced to GitHub, with buttons to view the commit, add a note or flag it for review." />

**Works on:** LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward, AtCoder, CSES and Code360 (Coding Ninjas).

## What lands in your repo

Each problem gets a folder with your solution and a README holding its stats and your notes. You can also have CodeSync keep an index of everything you've solved in the main README.

```text
dsa-solutions/
├── README.md                     # index of solved problems (optional)
├── LeetCode/Easy/0001-two-sum/
│   ├── solution.py
│   ├── solution.cpp              # another language, saved side by side
│   └── README.md
└── Codeforces/800/1950A-stair-peak-or-neither/
    ├── solution.cpp
    └── README.md
```

Commit messages carry the result:

```text
feat(LeetCode): 0001. Two Sum [Easy] (Python3) - Runtime: 3 ms (92.4%), Memory: 17.8 MB (81.2%)
```

## Install

CodeSync isn't in the Chrome Web Store, so you load it yourself. You only do this once.

1. Download `codesync-v<version>.zip` from the [latest release](https://github.com/realksm/codesync/releases/latest) and unzip it into a folder you'll keep, such as `Documents/codesync`. Chrome runs CodeSync from that folder, so don't delete it.
2. Go to `chrome://extensions` and turn on **Developer mode** in the top-right corner.
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. The setup tab opens by itself. [Connect GitHub](#connect-github), choose a repository, and click **Save Configuration**.
5. Solve something. Your next accepted solution is committed for you.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/img/repo-light.webp" />
  <img src="docs/assets/img/repo-dark.webp" width="570" alt="CodeSync settings for choosing a repository, branch, base folder and folder layout." />
</picture>

## Connect GitHub

You decide how much access CodeSync gets. It commits your solutions the same way with any of these.

| Way to connect | What it can reach | Pick it if |
| --- | --- | --- |
| **Sign in with GitHub** | Every repository you can write to | You want the quickest setup |
| **Fine-grained token** | Only the repositories you select | You want the tightest control |
| **Classic token** | Every repository you can write to with `repo`, or only public ones with `public_repo` | A fine-grained token won't work, such as for a repo where you're an outside collaborator |

**To sign in,** click **Sign in with GitHub** and enter the 8-character code on GitHub.

<details>
<summary><b>To use a fine-grained token for one repo</b></summary>

1. Create the repository on GitHub first, if you don't have one yet.
2. Open [GitHub's token page](https://github.com/settings/personal-access-tokens/new?name=CodeSync&contents=write) and choose an expiration date.
3. Under **Repository access**, choose **Only select repositories** and pick that repo.
4. Check that **Contents** is set to **Read and write**. The link above fills this in.
5. Generate the token, paste it in the **Use your own token** tab in CodeSync, and click **Verify Token**.

When the token expires, syncing stops until you paste in a new one.

</details>

To use a classic token instead, [create one on GitHub](https://github.com/settings/tokens/new?scopes=repo&description=CodeSync) and paste it in the same tab.

## What else it does

### Notes and reviews

A small dock on the problem page lets you add time and space complexity and a note, which are saved to that problem's README. Flag a problem to review it again after 3, 7, 14 and 30 days.

<img src="docs/assets/img/dock-note.png" width="440" alt="The CodeSync note window with time complexity O(1), space complexity O(n) and a short written note." />

### Your practice at a glance

The popup shows your solved count, a 12-week activity map, your streak, reviews that are due and a searchable history.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/img/popup-light.webp" />
  <img src="docs/assets/img/popup-dark.webp" width="340" alt="CodeSync popup with demo data: 22 solved, an activity map, one review due and recent syncs." />
</picture>

### Import past solutions

Bring in accepted solutions from LeetCode (while signed in), Codeforces (by handle) and AtCoder (by username). Commit them in batches, or one per problem with its original date. You can pause and pick it up later.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/img/import-light.webp" />
  <img src="docs/assets/img/import-dark.webp" width="570" alt="Import settings with a choice of platform, batch limit and commit mode." />
</picture>

### Settings worth knowing

- **Folder layout:** organize by difficulty, by topic, flat, or with your own template.
- **Separate repos:** send each site to a different repository, branch or folder.
- **Keep Multiple Approaches:** save another solution in the same language as `solution-2` instead of replacing the first.
- **Site switches:** turn off any site you don't want synced.
- **Export and import settings:** move your setup to another computer. Your GitHub token is left out.

## Updating

Chrome doesn't update extensions installed this way, so the popup tells you when there's a new version.

1. Download the new zip from the [latest release](https://github.com/realksm/codesync/releases/latest).
2. Replace the files in your CodeSync folder with the new ones.
3. Go to `chrome://extensions` and click the reload icon on CodeSync. Your settings and history stay.

<details>
<summary><b>Coming from v3.0.1 or earlier? Do this once</b></summary>

v3.0.2 gave CodeSync a permanent extension ID, so Chrome treats it as a new extension.

1. In the old version's Settings, click **Export Settings JSON**.
2. Remove the old version on `chrome://extensions`.
3. [Install](#install) the latest version, connect GitHub and choose your repository.
4. Click **Import Settings JSON**.
5. Click **Sync** in the popup to restore your solved history from your GitHub README.

</details>

## Privacy

Your GitHub token is stored in your browser and sent only to GitHub. CodeSync has no server, no analytics and no tracking. The [privacy policy](PRIVACY.md) lists every request it makes.

## Help and development

Something not working? [Report a problem](https://github.com/realksm/codesync/issues). To run CodeSync from source, see how it's built or add a site, read [DEVELOPMENT.md](DEVELOPMENT.md).

## License

CodeSync's code is available under the [MIT License](LICENSE). The bundled fonts and site logos belong to their owners and keep their own terms.

CodeSync is not affiliated with GitHub or the coding sites it supports.
