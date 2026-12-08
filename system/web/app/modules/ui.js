"use strict";

Retro.el = function (tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== null) element.setAttribute(key, value);
  }
  element.append(...children.filter(child => child != null));
  return element;
};

Retro.download = function (name, data, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = Retro.el("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};

Retro.description = function (parent, source, format) {
  const el = Retro.el;
  // This deliberately small Markdown subset only ever produces DOM nodes and text.
  const inline = text => {
    const parts = [];
    const tokens = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
    let offset = 0;
    for (const match of text.matchAll(tokens)) {
      parts.push(text.slice(offset, match.index));
      if (match[1]) parts.push(el("code", {}, match[1]));
      else if (match[2]) parts.push(el("strong", {}, match[2]));
      else if (match[3]) parts.push(el("em", {}, match[3]));
      else {
        try {
          const url = new URL(match[5]);
          if (url.username || url.password) throw new Error("credentials");
          parts.push(el("a", { href: url.href, target: "_blank", rel: "noopener noreferrer" }, match[4]));
        } catch {
          parts.push(match[0]);
        }
      }
      offset = match.index + match[0].length;
    }
    parts.push(text.slice(offset));
    return parts;
  };

  for (const block of source.trim().split(/\r?\n\s*\r?\n/)) {
    if (!block) continue;
    const lines = block.split(/\r?\n/);
    const list = format === "markdown" && lines.every(line => /^\s*(?:[-*]|\d+\.)\s+/.test(line));
    if (list) {
      const tag = /^\s*\d/.test(lines[0]) ? "ol" : "ul";
      parent.append(el(tag, {}, ...lines.map(line => el("li", {},
        ...inline(line.replace(/^\s*(?:[-*]|\d+\.)\s+/, ""))))));
    } else {
      parent.append(el("p", {}, ...(format === "markdown" ? inline(block) : [block])));
    }
  }
};
