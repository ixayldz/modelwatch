# ModelWatch

[Website / Türkçe tanıtım](https://ixayldz.github.io/modelwatch/) · [Download ZIP](https://github.com/ixayldz/modelwatch/archive/refs/heads/main.zip) · [MIT](LICENSE)

A Windows widget for comparing model names across Codex, Claude Code (including local Desktop Code sessions), OpenCode, T3 Code, Cursor, Antigravity and Gemini CLI. The optional dashboard runs on localhost. Both interfaces are in Turkish. No npm install, account, proxy or API key is required.

## Windows

Install [Node.js 24](https://nodejs.org/), extract the ZIP and double-click **ModelWatch.cmd**. The widget uses Windows PowerShell 5.1 and WPF. If local policy blocks downloaded scripts, use a reviewed Git checkout or the optional dashboard. The launcher does not change execution policy.

- Drag the title to move the widget. Click **−** to collapse it, **+** to expand and **×** to stop its reader.
- **Oto** shows the most recent record without a known subagent flag. Click it for a menu with the latest observed name per application. Select a source to pin it. Detection uses common data directories and PATH commands, so a stale directory can appear and a custom installation may be missed.
- **Beklenen modeli belirle** saves an exact expected model ID for future observations from that application. Use **Kaldır** to remove it. This local preference lives in `~/.modelwatch/targets.json`. It never changes your editor's model. A matching preference alone cannot confirm a request. A preference mismatch is shown separately from the model originally requested.
- A red banner shows the latest name mismatch across apps in the last 24 hours, even in compact mode. Click it to dismiss. The banner also surfaces explicit server fallback and conflicting Claude telemetry. Missing fields, automatic routing labels and recognized subagents do not generate name mismatch alerts.
- The displayed time is the record timestamp. A previous session can remain visible while idle.
- Run `powershell.exe -NoProfile -STA -File .\widget.ps1 -Check` in the project directory to diagnose startup.

## Sources

| Source | Input | What you can compare |
| --- | --- | --- |
| Codex | Local sessions | Turn setting and usage model if both appear |
| Claude Code | Local project transcripts, optional hooks and OTLP | requestedModel and message.model when present. Local Desktop Code sessions can share these sources. Regular Desktop chats are outside this reader. |
| Gemini CLI | Session JSON or JSONL in `~/.gemini/tmp/*/chats` | Gemini message model. A single JSON document over 2 MiB is skipped. |
| OpenCode | `~/.local/share/opencode/opencode.db` or OPENCODE_DB | User model.modelID and assistant modelID joined by parentID in the same session. |
| T3 Code | `~/.t3/userdata/statev2.sqlite` or MODELWATCH_T3_DB | The root run's modelSelection.model and provider turn's model, linked by thread, run and node. Requires [V2](https://github.com/pingdotgg/t3code/blob/main/docs/user/thread-migration.md). |
| Antigravity | [Local transcripts and optional hooks](https://antigravity.google/docs/hooks/) | MODEL steps plus separate PreInvocation and PostInvocation pairs with matching conversation, initial step count and invocation number. |
| Cursor | Optional [agent hooks](https://cursor.com/marketplace/hooks/afteragentresponse) | beforeSubmitPrompt and afterAgentResponse labels joined by conversation and generation ID. |

The SQLite readers open databases read-only and sample up to 500 recent records. T3 Code, Gemini CLI and Cursor were tested with synthetic data. Antigravity transcript rows and hook events are different observations, not a count of unique API calls. A provider or editor can repeat a configured label without disclosing the actual model. Missing fields do not establish a match.

### Claude Code

The passive reader groups assistant fragments by requestId, falling back to message.id. It compares requestedModel against message.model. The requested name is the one recorded for the API call and may differ from the original menu selection. Conflicting fragments stay unclassified. Older clients can omit either field.

Run one of these commands from the repository root. Restart ModelWatch and start a fresh Claude Code session after a change.

- `node claude-setup.mjs hooks` adds SessionStart, PreModelSwitch and PostModelSwitch without enabling telemetry.
- `node claude-setup.mjs install` adds those hooks and local OTLP log export. It refuses to replace existing telemetry settings. Use hooks alone when another collector is configured.
- `node claude-setup.mjs remove` removes managed entries while preserving other settings. It leaves local event files in place.

The installer writes user settings in CLAUDE_CONFIG_DIR (default ~/.claude) and copies the hook reader under ~/.modelwatch/claude. Run it again after updates. The widget or dashboard must be running to receive OTLP HTTP/JSON on 127.0.0.1:4783/v1/logs. Only one receiver can own the port. Both views read the same local event file. Keep the generated header value private. Metrics, traces, prompt text, response text, tool details and raw API bodies are disabled in this profile.

The collector accepts API request, error and refusal events with request IDs. It joins hashed IDs to transcript entries and shows durations and token counts when available. Unlinked events remain separate. The widget shows the latest switch and the dashboard lists recent events independently of request filters. A pre-switch event is only an attempt. Automatic session changes are distinct from a server fallback explicitly reported by server_fallback_hop. Per-turn substitutions can leave the session model unchanged.

Even without SQLite history, advanced mode writes normalized metadata to ~/.modelwatch/claude/events.jsonl. This file resets at about 2 MiB. Only the last seven days are read. To clear it, remove the integration, close the readers and delete the event file. No prompt or response text is stored by the collector.

See [Claude Code hooks](https://code.claude.com/docs/en/hooks) and [monitoring](https://code.claude.com/docs/en/monitoring-usage).

### Editor hooks

Select Cursor or Antigravity in the widget and click **Yerel hook kur / güncelle**, or run `node editor-setup.mjs Cursor install` or `node editor-setup.mjs Antigravity install`. Restart that editor. Replace install with remove to disconnect. The installer merges entries into `~/.cursor/hooks.json` or `~/.gemini/config/hooks.json`. It migrates the old Cursor handler from this checkout. Reinstall after updating ModelWatch.

The handlers process events locally and keep only event type, timestamp, model label, child flag and opaque identifiers under `~/.modelwatch/{cursor,antigravity}/events.jsonl`. These files rotate at roughly 2 MiB independently of SQLite history. Inputs over 4 Mi characters are ignored. Without a matching pair of IDs, a post-event can show a name but no comparison. ModelWatch does not request a new response or modify prompts.

## Dashboard (optional)

```sh
git clone https://github.com/ixayldz/modelwatch.git
cd modelwatch
node server.mjs
```

Open http://127.0.0.1:4782/ for the chart, agent filters, per-record details and filtered JSON download. Use **Bildirim aç** for new main-agent differences while the page remains open. Desktop delivery depends on browser support and permission. Ctrl+C stops the server.

## What the names mean

| Display | Evidence |
| --- | --- |
| Eşleşti | Both application model fields agree on the linked records. |
| Farklı | The strings differ. Check aliases, version labels and fallback settings before inferring a routing change. |
| Karşılaştırılamadı | At least one field is absent or the same request contains conflicting model labels. |

No client log proves which weights executed remotely. Token counts come from Codex usage.total_tokens or Claude input, output, cache creation and cache read counts. An unmatched Codex turn can remain pending. The widget excludes detected subagents from the main comparison.

## Data boundaries

Every five seconds the reader checks the latest 16 JSONL files per source under `$CODEX_HOME/sessions` (default `~/.codex/sessions`) and `~/.claude/projects`. It reads up to 2 MiB from each tail plus a small Codex header. Incomplete lines, changed formats, missing turn starts and unmarked subagents can affect coverage. The dashboard's time filters apply to the available sample.

Raw lines are parsed in memory. The output contains model names, timestamps, usage, source and short hashed identifiers. It excludes prompts, responses and file paths. The widget starts a local child process and needs no HTTP server. The dashboard binds only to IPv4 loopback. Local processes can access it. Review exports before sharing.

History is off by default. Run `node server.mjs --history` or `powershell.exe -NoProfile -STA -File .\widget.ps1 -History` to retain observed usage records in `~/.modelwatch.sqlite` using Node's built-in SQLite. The reader prunes records older than seven days while active and displays the latest 20,000. Stop readers and remove that file to clear retained data. No historical backfill is guaranteed.

## Development

Run `node --test` with Node.js 24. The static bilingual website lives in `docs/`. Contributions are welcome. Include a synthetic fixture for parser changes and keep real logs, private paths and credentials out of issues and pull requests.

## Türkçe

Node.js 24 kurulu bir Windows bilgisayarda arşivi çıkarıp **ModelWatch.cmd** dosyasını aç. Sağ üstteki göstergeyi başlığından sürükleyebilirsin. **Oto** ile kaynak seçebilir, **−** ile küçültebilirsin. Ayrıntılı görünüm için proje klasöründe `node server.mjs` çalıştır. Model adlarının eşleşmesi sunucuda çalışan modeli doğrulamaz. Geçmiş kaydı varsayılan olarak kapalıdır.
