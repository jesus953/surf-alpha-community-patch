(function () {
  "use strict";
  var C = window.__BFM__ || {};
  var T = {
    es: {
      kicker: "Navegar por mí", search: "Buscando en la web…", read: "Leyendo fuentes…", readN: "Leyendo {n} fuentes…", readP: "Leyendo fuentes… {d}/{t}",
      write: "Redactando el resumen…", writeM: "Redactando con {m}…", sources: "Fuentes", regen: "↻ Regenerar",
      disclaimer: "Resumen generado con IA a partir de estas fuentes. Puede contener errores: comprueba los datos importantes.",
      cached: "Guardado · {t}", justNow: "hace un momento", minAgo: "hace {n} min", hAgo: "hace {n} h",
      took: "{s} s", askTitle: "¿Generar este resumen?", askBody: "Esta página la abrió otra web. Para no gastar tu API sin querer, confirma la búsqueda.", askBtn: "✨ Buscar",
      noKeyT: "🔑 Falta la clave de API", noKeyB: "El modelo seleccionado ({m}) no tiene clave. Abre Ajustes (Ctrl+,) → IA y añade tu clave de OpenAI o Anthropic.",
      noModelT: "🤖 No hay modelo seleccionado", noModelB: "Elige un modelo en Ajustes (Ctrl+,) → IA.",
      noEndT: "🔌 Modelo personalizado sin endpoint", noEndB: "El modelo {m} no tiene URL configurada. Revísalo en Ajustes → IA.",
      unsupT: "🤖 Modelo no compatible", unsupB: "Navegar por mí funciona con modelos de OpenAI, Anthropic, Google o personalizados. Cambia el modelo en Ajustes → IA.",
      searchT: "🌐 No se pudo buscar en la web", searchB: "DuckDuckGo no respondió. Comprueba la conexión y vuelve a intentarlo.",
      noResT: "🔎 Sin resultados", noResB: "No se encontró nada para esta búsqueda. Prueba con otras palabras.",
      noSrcT: "📄 No se pudo leer ninguna fuente", noSrcB: "Las páginas encontradas no se pudieron abrir. Vuelve a intentarlo.",
      llmT: "⚠️ El modelo devolvió un error", proxyT: "⚠️ El proxy de IA de Surf no responde", proxyB: "Reinicia Surf. Si sigue, el puerto 47654 está ocupado.",
      retry: "Reintentar", emptyT: "Escribe una búsqueda", emptyB: "Usa la barra de direcciones: «? tu pregunta».", connLost: "Se perdió la conexión con Surf.",
    },
    en: {
      kicker: "Browse for me", search: "Searching the web…", read: "Reading sources…", readN: "Reading {n} sources…", readP: "Reading sources… {d}/{t}",
      write: "Writing the summary…", writeM: "Writing with {m}…", sources: "Sources", regen: "↻ Regenerate",
      disclaimer: "AI-generated summary based on these sources. It may contain mistakes: double-check important facts.",
      cached: "Saved · {t}", justNow: "just now", minAgo: "{n} min ago", hAgo: "{n} h ago",
      took: "{s} s", askTitle: "Generate this summary?", askBody: "This page was opened by another website. To avoid spending your API by accident, confirm the search.", askBtn: "✨ Search",
      noKeyT: "🔑 API key missing", noKeyB: "The selected model ({m}) has no key. Open Settings (Ctrl+,) → AI and add your OpenAI or Anthropic key.",
      noModelT: "🤖 No model selected", noModelB: "Pick a model in Settings (Ctrl+,) → AI.",
      noEndT: "🔌 Custom model without endpoint", noEndB: "Model {m} has no URL. Check it in Settings → AI.",
      unsupT: "🤖 Unsupported model", unsupB: "Browse for me works with OpenAI, Anthropic, Google or custom models. Change the model in Settings → AI.",
      searchT: "🌐 Web search failed", searchB: "DuckDuckGo didn't respond. Check your connection and try again.",
      noResT: "🔎 No results", noResB: "Nothing was found for this query. Try different words.",
      noSrcT: "📄 Couldn't read any source", noSrcB: "The pages found couldn't be opened. Try again.",
      llmT: "⚠️ The model returned an error", proxyT: "⚠️ Surf's AI proxy isn't responding", proxyB: "Restart Surf. If it persists, port 47654 is busy.",
      retry: "Retry", emptyT: "Type a search", emptyB: "Use the address bar: “? your question”.", connLost: "Lost connection to Surf.",
    },
  };
  var L = T[C.lang] || T.es;
  function t(k, v) { var s = L[k] || T.es[k] || k; if (v) for (var x in v) s = s.split("{" + x + "}").join(v[x]); return s; }
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  if (C.style === "dark" || C.style === "light") root.setAttribute("data-style", C.style);
  if (C.preset && C.preset !== "default" && C.preset !== "custom") root.setAttribute("data-preset", C.preset);
  document.querySelectorAll("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
  $("readLabel").textContent = t("read");
  $("writeLabel").textContent = t("write");
  $("regen").textContent = t("regen");

  var q = C.q || "";
  $("q").textContent = q || t("emptyT");

  // ------------------------------------------------------------ markdown (safe: escape first)
  var sources = [];
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(u) ? u : null; }
  function cite(n) {
    var s = sources[n - 1];
    if (!s) return '<span class="cite-x">[' + n + "]</span>";
    return '<a class="cite" href="' + esc(s.url) + '" target="_blank" rel="noopener" title="' + esc(s.title + " — " + s.domain) + '">' + n + "</a>";
  }
  function inline(s) {
    var codes = [];
    s = s.replace(/`([^`]+)`/g, function (m, c) { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
    s = esc(s);
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, function (m, txt, url) { var u = safeUrl(url.replace(/&amp;/g, "&")); return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + txt + "</a>" : txt; });
    s = s.replace(/\[(\d{1,2}(?:\s*[,;]\s*\d{1,2})*)\]/g, function (m, list) { return list.split(/[,;]/).map(function (x) { return cite(parseInt(x, 10)); }).join(""); });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>").replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/\u0000(\d+)\u0000/g, function (m, i) { return "<code>" + esc(codes[+i]) + "</code>"; });
    return s;
  }
  function isTableSep(l) { return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l); }
  function cells(l) { l = l.trim().replace(/^\|/, "").replace(/\|$/, ""); return l.split("|").map(function (c) { return c.trim(); }); }
  function render(md) {
    var lines = md.replace(/\r/g, "").split("\n"), out = [], i = 0, list = null, para = [];
    function flushPara() { if (para.length) { var txt = para.join(" "); var cls = /^\s*\*\*\s*TL;?DR/i.test(txt) ? ' class="tldr"' : ""; out.push("<p" + cls + ">" + inline(txt) + "</p>"); para = []; } }
    function closeList() { if (list) { out.push("</" + list + ">"); list = null; } }
    while (i < lines.length) {
      var l = lines[i];
      if (/^\s*```/.test(l)) { flushPara(); closeList(); var code = []; i++; while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]); i++; out.push("<pre><code>" + esc(code.join("\n")) + "</code></pre>"); continue; }
      var h = l.match(/^\s*(#{1,6})\s+(.*)$/);
      if (h) { flushPara(); closeList(); var lv = Math.min(4, Math.max(2, h[1].length)); out.push("<h" + lv + ">" + inline(h[2].replace(/\s*#+\s*$/, "")) + "</h" + lv + ">"); i++; continue; }
      if (/^\s*\|.*\|/.test(l) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        flushPara(); closeList();
        var head = cells(l), rows = []; i += 2;
        while (i < lines.length && /^\s*\|.*\|?\s*$/.test(lines[i]) && lines[i].indexOf("|") >= 0) rows.push(cells(lines[i++]));
        out.push('<div class="tbl"><table><thead><tr>' + head.map(function (c) { return "<th>" + inline(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
          rows.map(function (r) { return "<tr>" + head.map(function (_, k) { return "<td>" + inline(r[k] || "") + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>");
        continue;
      }
      if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(l)) { flushPara(); closeList(); out.push("<hr>"); i++; continue; }
      var ul = l.match(/^\s*[-*•]\s+(.*)$/), ol = l.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ul || ol) {
        flushPara();
        var want = ul ? "ul" : "ol";
        if (list !== want) { closeList(); out.push("<" + want + ">"); list = want; }
        out.push("<li>" + inline((ul || ol)[1]) + "</li>"); i++; continue;
      }
      if (/^\s*>\s?/.test(l)) { flushPara(); closeList(); out.push("<blockquote>" + inline(l.replace(/^\s*>\s?/, "")) + "</blockquote>"); i++; continue; }
      if (!l.trim()) { flushPara(); closeList(); i++; continue; }
      closeList(); para.push(l.trim()); i++;
    }
    flushPara(); closeList();
    return out.join("");
  }

  // ------------------------------------------------------------ UI helpers
  function favicon(domain) { return "https://icons.duckduckgo.com/ip3/" + encodeURIComponent(domain) + ".ico"; }
  function img(domain) { var im = document.createElement("img"); im.src = favicon(domain); im.alt = ""; im.loading = "lazy"; im.referrerPolicy = "no-referrer"; im.onerror = function () { im.style.visibility = "hidden"; }; return im; }
  function chipsFrom(list, pending) {
    var box = $("chips"); box.innerHTML = ""; box.hidden = !list.length;
    list.forEach(function (s, i) {
      var a = document.createElement("a"); a.className = "chip" + (pending ? " pending" : ""); a.href = s.url; a.target = "_blank"; a.rel = "noopener"; a.title = s.title || s.domain;
      a.style.animationDelay = (i * 60) + "ms";
      var n = document.createElement("span"); n.className = "n"; n.textContent = s.n || (i + 1);
      var d = document.createElement("span"); d.className = "d"; d.textContent = s.domain;
      a.appendChild(n); a.appendChild(img(s.domain)); a.appendChild(d); box.appendChild(a);
    });
  }
  function sourceList(list) {
    var ol = $("srcList"); ol.innerHTML = "";
    list.forEach(function (s) {
      var li = document.createElement("li"), a = document.createElement("a"); a.className = "src"; a.href = s.url; a.target = "_blank"; a.rel = "noopener";
      var n = document.createElement("span"); n.className = "n"; n.textContent = s.n;
      var body = document.createElement("div");
      var tt = document.createElement("div"); tt.className = "t"; tt.textContent = s.title || s.domain;
      var u = document.createElement("div"); u.className = "u"; u.appendChild(img(s.domain)); u.appendChild(document.createTextNode(s.domain));
      body.appendChild(tt); body.appendChild(u);
      if (s.snippet) { var sn = document.createElement("div"); sn.className = "s"; sn.textContent = s.snippet; body.appendChild(sn); }
      a.appendChild(n); a.appendChild(body); li.appendChild(a); ol.appendChild(li);
    });
    $("sources").hidden = !list.length;
  }
  function setStep(step) {
    $("status").hidden = false;
    var order = ["search", "read", "write"], idx = order.indexOf(step);
    document.querySelectorAll(".steps li").forEach(function (li) {
      var k = order.indexOf(li.getAttribute("data-step"));
      li.className = k < idx ? "done" : k === idx ? "active" : "";
    });
  }
  function ago(ts) {
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return t("justNow");
    if (m < 60) return t("minAgo", { n: m });
    return t("hAgo", { n: Math.round(m / 60) });
  }
  function notice(title, body, btnLabel, onClick, detail) {
    var n = $("notice"); n.innerHTML = ""; n.hidden = false;
    var h = document.createElement("h3"); h.textContent = title; n.appendChild(h);
    if (body) { var p = document.createElement("p"); p.textContent = body; n.appendChild(p); }
    if (detail) { var c = document.createElement("p"); var code = document.createElement("code"); code.textContent = detail; c.appendChild(code); n.appendChild(c); }
    if (btnLabel) { var b = document.createElement("button"); b.className = "primary"; b.textContent = btnLabel; b.onclick = onClick; n.appendChild(b); }
  }
  function showModel(label) { if (label) { var m = $("model"); m.hidden = false; m.textContent = "🤖 " + label; } }

  // ------------------------------------------------------------ stream
  var es = null, text = "", raf = 0;
  function paint() { raf = 0; var a = $("answer"); a.hidden = false; a.innerHTML = render(text); }
  function schedule() { if (!raf) raf = requestAnimationFrame(paint); }

  function failNotice(d) {
    var m = d.label || (C.model && C.model.label) || "";
    var map = {
      "no-key": ["noKeyT", "noKeyB"], "no-model": ["noModelT", "noModelB"], "no-endpoint": ["noEndT", "noEndB"], "unsupported": ["unsupT", "unsupB"],
      search: ["searchT", "searchB"], noresults: ["noResT", "noResB"], nosources: ["noSrcT", "noSrcB"], proxy: ["proxyT", "proxyB"], empty: ["emptyT", "emptyB"],
    };
    var k = map[d.code];
    var config = d.code === "no-key" || d.code === "no-model" || d.code === "no-endpoint" || d.code === "unsupported" || d.code === "empty";
    if (k) notice(t(k[0]), t(k[1], { m: m }), config ? null : t("retry"), function () { start(true); }, d.code === "search" ? d.message : null);
    else notice(t("llmT"), (d.status ? "HTTP " + d.status + " · " : "") + (d.message || ""), t("retry"), function () { start(true); });
  }

  function start(fresh) {
    if (es) { try { es.close(); } catch (e) {} }
    text = ""; sources = [];
    $("notice").hidden = true; $("answer").hidden = true; $("answer").innerHTML = ""; $("sources").hidden = true; $("chips").hidden = true;
    $("regen").hidden = true; $("when").hidden = true;
    $("readLabel").textContent = t("read"); $("writeLabel").textContent = t("write");
    var finished = false, model = (C.model && C.model.label) || "";
    var nav = /[?&]nav=1(&|$)/.test(location.search);
    es = new EventSource("/api/stream?q=" + encodeURIComponent(q) + (fresh ? "&fresh=1" : "") + (nav ? "&nav=1" : ""));
    es.addEventListener("redirect", function (e) {
      finished = true; es.close();
      var u = JSON.parse(e.data).url;
      if (/^https?:\/\//i.test(u)) location.replace(u);
    });
    es.addEventListener("model", function (e) { var d = JSON.parse(e.data); model = d.label; showModel(d.label); });
    es.addEventListener("status", function (e) {
      var d = JSON.parse(e.data); setStep(d.step);
      if (d.step === "read" && d.total) $("readLabel").textContent = t("readN", { n: d.total });
      if (d.step === "write") $("writeLabel").textContent = model ? t("writeM", { m: model }) : t("write");
    });
    es.addEventListener("candidates", function (e) { chipsFrom(JSON.parse(e.data), true); });
    es.addEventListener("progress", function (e) { var d = JSON.parse(e.data); $("readLabel").textContent = t("readP", { d: d.done, t: d.total }); });
    es.addEventListener("sources", function (e) { sources = JSON.parse(e.data); chipsFrom(sources, false); sourceList(sources); });
    es.addEventListener("delta", function (e) { var d = JSON.parse(e.data); text += d.t; $("answer").classList.add("streaming"); schedule(); });
    es.addEventListener("done", function (e) {
      finished = true; es.close();
      var d = JSON.parse(e.data);
      $("answer").classList.remove("streaming"); paint();
      $("status").hidden = true;
      var w = $("when"); w.hidden = false; w.textContent = d.cached ? t("cached", { t: ago(d.ts) }) : t("took", { s: ((d.ms || 0) / 1000).toFixed(1) });
      $("regen").hidden = false;
    });
    es.addEventListener("fail", function (e) {
      finished = true; es.close(); $("status").hidden = true; $("answer").classList.remove("streaming");
      if (text) paint();
      failNotice(JSON.parse(e.data));
    });
    es.onerror = function () {
      if (finished) return;
      finished = true; try { es.close(); } catch (x) {}
      $("status").hidden = true;
      notice(t("connLost"), "", t("retry"), function () { start(false); });
    };
  }
  $("regen").onclick = function () { start(true); };

  if (C.model && C.model.label) showModel(C.model.label);
  if (!q) notice(t("emptyT"), t("emptyB"));
  else if (C.autostart) start(false);
  else notice(t("askTitle"), t("askBody"), t("askBtn"), function () { start(false); });
})();
