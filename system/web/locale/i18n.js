"use strict";

window.RetroLocale = (() => {
  const language = window.RETRO_SITE_CONFIG?.language === "en" ? "en" : "ru";
  const russian = window.RetroRussian ?? {};
  const dictionary = (language === "en" ? window.RetroEnglish : russian) ?? russian;

  function t(key, ...values) {
    const text = dictionary[key] ?? russian[key] ?? key;
    return text.replace(/\{(\d+)\}/g, (slot, index) => String(values[index] ?? slot));
  }

  function apply(root) {
    for (const [selector, attribute] of [
      ["data-i18n", null], ["data-i18n-label", "aria-label"],
      ["data-i18n-title", "title"], ["data-i18n-placeholder", "placeholder"],
    ]) {
      for (const element of root.querySelectorAll(`[${selector}]`)) {
        const value = t(element.getAttribute(selector));
        if (attribute) element.setAttribute(attribute, value);
        else element.textContent = value;
      }
    }
  }

  document.documentElement.lang = language;
  apply(document);
  return { language, t, apply };
})();
