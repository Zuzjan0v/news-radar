# News Radar

[Русская версия](README.ru.md)

News Radar is a personal news terminal for Windows. It collects market news from many sources into one live feed, highlights the stories about the stocks and coins you follow, and shows how the price moved after each story.

Everything runs on your own PC. There is no News Radar account and no News Radar server. The app only shows information: it does not trade, place orders or give investment advice.

**In short:** a local Node.js collector (RSS + optional keyed APIs) with de-duplication, an SQLite store and a live web UI, wrapped in an Electron tray app. 66 automated tests, no cloud backend, API keys encrypted with Windows DPAPI.

![News feed](docs/screenshots/feed.png)

| Trading sessions | Mobile width (390 px) |
|---|---|
| ![Trading sessions](docs/screenshots/sessions.png) | ![Feed on a narrow screen](docs/screenshots/feed-mobile.png) |

Screenshots: real public news from the free feeds, a fresh data folder with no API keys, English interface.

## Run from source (recommended for a first look)

This runs exactly the code in this repository in your browser. No installer and no unsigned executable are involved.

Requires [Node.js 24](https://nodejs.org) or newer (tested with Node.js 24.22.1 on Windows 11).

```powershell
git clone https://github.com/Zuzjan0v/news-radar.git
cd news-radar
npm ci
npm test
npm start
```

Then open `http://127.0.0.1:47835`. The server listens only on your own PC. To keep a trial run separate from an installed copy, set a different data folder and port first, for example `$env:NR_DATA_DIR="$PWD\trial-data"; $env:NR_PORT="47836"`. Stop the server with Ctrl+C.

The Electron window and tray icon (`desktop/`) are not needed for this; they are part of the installer.

## Install (Windows installer)

**The installer is not code-signed.** It is a hobby project, so Windows SmartScreen may warn about an unknown publisher. If you are not comfortable running an unsigned installer, use **Run from source** above.

1. Download [NewsRadar-Setup-1.7.0.exe](https://github.com/Zuzjan0v/news-radar/raw/main/installer/NewsRadar-Setup-1.7.0.exe) (129 MB).
2. Check the file before running it. The SHA-256 must match:
   ```powershell
   Get-FileHash .\NewsRadar-Setup-1.7.0.exe -Algorithm SHA256
   # 997A5CA1FD7D6D62684B99989216D77DE07F4ED7AD6675A4DE2573D840F3FA5A
   ```
   You can also scan it with Microsoft Defender (right-click → Scan with Microsoft Defender).
3. Run it. Administrator rights are not needed. The installer itself is in Russian.
4. Start **News Radar** from the Start menu.

You need 64-bit Windows and an internet connection. Chrome and Node.js do not have to be installed; the app brings its own copies of what it needs.

**Switch to English:** the interface starts in Russian. On the news feed, open the **Вид** (View) menu and pick **English** under **Язык · Language · Sprache**. German is available too. News stories stay in their original language.

## How it works

The app has two parts:

- **The collector** is a small background program. It checks the sources, removes duplicates and saves the news in a local database.
- **The window** shows what the collector has saved. New stories appear by themselves, without refreshing.

Closing the main window hides it in the system tray. News collection, sounds and notifications keep working. To stop everything, right-click the tray icon and choose **Выйти и остановить сбор** (Quit and stop collecting). Nothing is collected while the PC is asleep or off.

## What you can do

### Read the feed

Each story shows when it was published, when it reached your PC and how long ago that was. When several sources report the same story, they are grouped into one card. You can search, filter by topic, save favorites, pause the feed or switch to a compact view.

### Follow your assets

Open **Settings → My assets & alerts** and tick what you want to follow. The list has about 100 popular stocks and coins, and the search also finds coins traded against USDT on Binance.

Click an asset to choose which news about it matters, for example price, leadership, earnings, deals or regulation. You can also add your own words, such as a product or a person's name. Matching stories are marked as priority and labelled, for example "NVDA · leadership".

### Get alerts

The app can play a sound and show a Windows notification for priority news. It can also warn you when at least four different stories about one asset appear within 10 minutes, and one hour before an important economic event.

### See the price reaction

Stories about your assets show the price change 5 minutes, 15 minutes and 1 hour after publication. **What moved the market** lists the stories followed by the largest moves. A price move after a story does not prove that the story caused it.

### Build summaries

Choose a period and a topic, or one of your assets, and the app collects the main stories with links to the originals. With local AI set up, it can also write a short overview.

### Check calendars and charts

- **Calendar:** economic events, company earnings dates and reminders before stock exchanges open.
- **Market sessions:** whether the US and Tokyo exchanges are open now, in your time zone.
- **Charts:** three TradingView charts and a ticker tape, which can also open in a window that stays on top.

## News sources

The app works without any keys. The free feeds include CNBC, CoinDesk, Cointelegraph, the Federal Reserve, Seeking Alpha, Nasdaq, WSJ Markets, The Block and Decrypt. They are checked every 10 seconds by default, and you can add your own RSS feeds, up to 20 in total.

You can connect more services with your own key in **Settings → Sources**:

| Service | What it adds |
|---|---|
| Finnhub | News about the stocks you follow and the crypto market |
| CryptoPanic | Crypto news about the coins you follow |
| Benzinga | A live news stream, plus data for the economic and earnings calendars |

Access, limits and prices are set by each service. How fast a story arrives depends mostly on how quickly the source publishes it, so delivery within a certain time is not guaranteed.

## Optional: local AI

Translation and AI summaries use [Ollama](https://ollama.com), a free program that runs AI models on your own PC. Your news is not sent to a cloud AI service.

1. Install Ollama.
2. Download the translation model (several gigabytes):

   ```
   ollama pull qwen3.5:9b
   ```

3. For AI summaries, enter the name of an installed model in **Settings → Translation & data**.

Stories can be translated into Russian or German. The model is loaded only for the task and unloaded afterwards. AI can make mistakes, so check important details in the original story.

## Your data and privacy

- News, settings and keys are stored in the `data` folder inside the app's folder.
- API keys are encrypted by Windows for your user account and are sent only to the service they belong to.
- The app's pages are available only on your own PC, at `http://127.0.0.1:47835`.
- The app connects to the internet to reach the news sources, the services you connect, TradingView for charts, and Binance and Yahoo Finance for prices.
- When you uninstall, the app asks whether to delete your data as well.

## If something goes wrong

| Problem | What to do |
|---|---|
| The app does not start | Run `RESTART.cmd` in the app's folder, then look at `data\server-error.log` |
| No new stories | Check that the feed is not paused, then look at the status of each source in **Settings → Sources** |
| No Windows notifications | Check Windows notification settings and Do Not Disturb, then use the test button in **Settings → My assets & alerts** |
| Translation does not work | Check that Ollama is running and the model is downloaded |

By default the app is installed in `%LOCALAPPDATA%\Programs\News Radar`. Run only one copy at a time, because each copy uses the same local address.

## For developers

The repository contains the source code. The Electron window (`DesktopApp`) and the bundled Node.js (`runtime`) are not included; they are part of the installer. With Node.js 24 or newer you can run the collector and use the app in a browser:

```
npm install
npm start
```

Then open `http://127.0.0.1:47835`.

### Tests

`npm test` runs Node's built-in test runner over `tests/*.test.mjs` — offline, with no API keys. It covers the HTTP API, feed parsing and de-duplication, followed assets, price-move timing, calendars and market sessions, the Benzinga/Finnhub/CryptoPanic clients (against local fixtures), summaries and translation safeguards.

Actual result on this code (Windows 11, Node.js 24.22.1):

```
ℹ tests 66
ℹ pass 66
ℹ fail 0
ℹ duration_ms ~1000
```

### Version numbers

The installer is **1.7.0** (set in `tools/installer.iss` and `tools/build-installer.ps1`). The source package and the local API still report **1.4.0** (`package.json`, `desktop/package.json`, `/api/health` and `/api/status` in `server.mjs`): the installer version was raised for each build, but these strings were never updated.

| Path | Contents |
|---|---|
| `server.mjs` | The collector and the local web server |
| `core.mjs`, `assets.mjs`, `events.mjs` | Topics, followed assets, price moves and events |
| `stream.mjs`, `rest-news.mjs`, `keyed-feeds.mjs` | Benzinga, Finnhub and CryptoPanic |
| `public/` | The interface, including translations in `i18n.js` |
| `desktop/` | The Electron window and tray icon |
| `tests/`, `tools/` | Tests, and scripts that build the installer |
