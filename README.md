# PromptNavigate (ChatGPT Tree Navigator)

Organize ChatGPT conversations into a navigable tree sidebar with search and export (Markdown/PDF) tools.

## Features
- Sidebar index of prompts with smooth scroll sync and active-state tracking
- In-chat search with highlight navigation and sidebar filtering
- Export selected prompts as Markdown or PDF (via bundled html2pdf)
- Light/dark theme awareness and collapse toggle

## Install (Load Unpacked)
1. Clone or download this repo.
2. In Chrome, open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the project folder.
4. Open chatgpt.com (or chat.openai.com) and the sidebar will appear; use the toggle on the right edge to hide/show.

## Development Notes
- Target: Manifest V3 content script (`content.js`) injected on chatgpt.com and chat.openai.com.
- Assets: `html2pdf.bundle.min.js` is shipped locally (no CDN) for PDF export.
- Styling: Core layout constants live in `styles.css` as CSS variables for width and toggle offset.
- Permissions: minimal (`storage`, `activeTab`) for state and page context access.

## Export Tips
- Use **Export Chat** → select prompts → choose Markdown or PDF.
- If PDF export fails, confirm `html2pdf.bundle.min.js` loads (bundled locally).

## Contributing
- Keep changes scoped to content script and styles; avoid expanding permissions unless necessary.
- Test on both chatgpt.com and chat.openai.com in light and dark modes.

## Distribution (Zip Package)
- Zip-based delivery is fine for local/offline users: they can download, unzip, and load as unpacked without npm steps.
- To create a clean zip on Windows PowerShell from the project root:
	- `Compress-Archive -Path * -DestinationPath PromptNavigate.zip -CompressionLevel Optimal -Force -Exclude PromptNavigate.zip`
	- Ensure the archive includes manifest.json, content.js, styles.css, icons/, html2pdf.bundle.min.js, and README.md.
	- Exclude VCS and build artifacts (e.g., .git/, node_modules/, dist/, .* caches).
- Quick validation: unzip to a fresh folder and load it via Load unpacked; confirm sidebar loads, search works, and exports function.

## License
This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
