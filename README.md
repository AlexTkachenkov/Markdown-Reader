# Markdown Reader

Drop a Markdown file on the page and read it: **https://alextkachenkov.github.io/Markdown-Reader/**

- Drop one or more files, choose them, or paste text. Each file gets its own tab.
- Tables, task lists, code blocks with a Copy button, notes (`> [!NOTE]`), a table of contents, and text from right to left.
- Light and dark, following your device. "Show source" shows the file as it is.
- **Export PDF** downloads a PDF named after the file: `notes.md` becomes `notes.pdf`. It is made in your browser, always light, with text
  you can select. "Print" opens the print window.
- **Your files stay in your browser.** Nothing is uploaded or kept, and the page is not allowed to load or send anything
  beyond its own code. Pictures on the web are not loaded, because that would tell their site what you read: you get a link instead.
- HTML in a file is cleaned before it is shown, and scripts in it never run.

## Your own copy

Prefer not to trust a website? "Download standalone version" gives you the whole reader in one file,
[`markdown-reader.html`](markdown-reader.html). Open it in any browser, also without a network connection. It shows
everything the same way.

Pictures and links that point to files beside the document can't be shown, because the page only gets the file you drop.

### Limits of the PDF

- Emoji, Arabic, Chinese and Hebrew with vowel points are saved as small pictures with invisible text over them. They can be searched
  and copied, but look less sharp when zoomed in. Hebrew and Arabic are searched and copied without their points. Chrome's
  own PDF viewer may not find emoji.
- Copying a line that mixes Hebrew and English may give the words in another order.
- The PDF uses the Noto Sans fonts, so it looks a little different from the screen. Pages are always A4.
- Tested in Chromium only, not yet in Firefox, Safari or on a phone. If it fails, use "Print" and save a PDF there.

## Files

GitHub Pages serves this folder as it is. `app.js` is the program and `pdf.js` makes the PDF. After changing anything, run `node build.mjs`, which
puts it all into `markdown-reader.html`. `vendor/` holds [marked](https://github.com/markedjs/marked) and
[DOMPurify](https://github.com/cure53/DOMPurify), and the [Noto](https://github.com/notofonts) fonts for the PDF (`fonts.py` writes
`fonts.js`), with their licenses.

## License

[MIT](LICENSE). The libraries in `vendor/` keep their own licenses.
