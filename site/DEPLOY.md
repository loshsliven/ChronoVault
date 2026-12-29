# Deploying the ChronoVault Download Page (Google Apps Script)

Everything for the public webpage lives in `site/gas/`. You can preview it locally without deploying, and publish it to Google Apps Script in under 5 minutes.

---

## 1. Build a Clean Release Zip
```bash
bash scripts/package-release.sh 2.8.1
```
This creates:
- `release/ChronoVault-Portable-v2.8.1-win-x64.zip` (zero personal data, zero-editing guardrail verified)
- `release/SHA256SUMS.txt`
- `release/release.json`

## 2. Upload the Zip to Google Drive
1. Upload `release/ChronoVault-Portable-v2.8.1-win-x64.zip` to Google Drive.
2. Right-click the file → **Share** → **General access: Anyone with the link (Viewer)**.
3. Copy the **file ID** from the link (`https://drive.google.com/file/d/<FILE_ID>/view`).

> **Future updates:** Right-click the existing zip in Drive → **File information → Manage versions → Upload new version**. The file ID stays identical, so the download URL never breaks.

## 3. Configure `site/gas/Code.gs`
Open `site/gas/Code.gs` and fill in:
- `ZIP_FILE_ID`: your Drive file ID from Step 2
- `SHA256`: the hash from `release/SHA256SUMS.txt`
- `YOUTUBE_ID` *(once the 45s film is ready)*: the 11-character YouTube ID (e.g. `dQw4w9WgXcQ`), or use `DRIVE_VIDEO_ID` if hosting the MP4 on Drive.
- *(Optional)* `SCREENSHOT_IDS.hero`: Drive file ID of a real ChronoVault UI screenshot to replace the animated hero mockup.

## 4. Preview Locally Before Deploying
```bash
python3 site/tools/build_preview.py
# Open site/preview/index.html in any browser
```
You can also test with a YouTube ID or download URL:
```bash
python3 site/tools/build_preview.py --youtube <YT_ID> --url "https://drive.google.com/uc?export=download&id=<FILE_ID>"
```

## 5. Deploy to Google Apps Script

### Option A — Copy-paste in Apps Script Editor (zero CLI setup)
1. Go to [script.new](https://script.new) and name the project **ChronoVault Download Page**.
2. In **Project Settings** (gear icon), enable **Show "appsscript.json" manifest file in editor**.
3. Replace `appsscript.json` and `Code.gs` with the files from `site/gas/`.
4. Click **+** → **HTML** three times and create `Index`, `Styles`, and `Script` (exact casing), pasting in each matching file from `site/gas/`.
5. Click **Deploy → New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Authorize Drive read-only access when prompted, then copy your public `https://script.google.com/macros/s/.../exec` URL.

### Option B — Deploy via `clasp` (CLI)
```bash
cd site/gas
npx @google/clasp login
npx @google/clasp create --type webapp --title "ChronoVault Download Page"
npx @google/clasp push
npx @google/clasp deploy --description "v2.8.1 launch"
```

> **Note on Google's top banner:** Web apps deployed from a personal `@gmail.com` account display a thin *"This application was created by a Google Apps Script user"* banner at the top. Deploying from a Google Workspace account or embedding the web app URL inside a Google Sites page removes or minimizes it.

> **After editing `CONFIG`:** Run `clearCache()` once in the Apps Script editor so the 10-minute `CacheService` entry refreshes immediately.
