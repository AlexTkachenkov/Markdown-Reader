# Markdown Reader

Drop a Markdown file on the page and read it: **https://alextkachenkov.github.io/Markdown-Reader/**

- Drop one or more files, choose them, or paste text. Each file gets its own tab.
- Tables, task lists, code blocks with a Copy button, notes (`> [!NOTE]`), a table of contents, and text from right to left.
- Light and dark, following your device. "Show source" shows the file as it is, and "Print" prints or saves a PDF.
- **Your files stay in your browser.** Nothing is uploaded or kept, and the page is not allowed to send data anywhere. Pictures
  that a document loads from the web are fetched from their own sites, as in any page.
- HTML in a file is cleaned before it is shown, and scripts in it never run.

Pictures and links that point to files beside the document can't be shown, because the page only gets the file you drop.

## Files

There is no build step: GitHub Pages serves this folder as it is. To run it yourself, put the folder on any web server.
`app.js` is the whole program. `vendor/` holds [marked](https://github.com/markedjs/marked) and
[DOMPurify](https://github.com/cure53/DOMPurify) with their licenses.
