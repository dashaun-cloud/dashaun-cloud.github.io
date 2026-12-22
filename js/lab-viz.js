/* ==========================================================================
   dashaun.cloud - Interactive Topology, Drill-Down, Model Catalog & Gallery
   Pure ES2022, zero build step, deterministic static rendering.
   ========================================================================== */

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const narrowScreen = window.matchMedia("(max-width: 1080px)");

  /* ------------------------------------------------------------------------
     Shared helpers
     ------------------------------------------------------------------------ */
  async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function renderLoadError(el, message, retry) {
    if (!el) return;
    el.innerHTML = `
      <div class="load-error" role="alert">
        <p>${escapeHtml(message)}</p>
        <button type="button" class="btn btn-sm">Try again</button>
      </div>`;
    el.querySelector("button").addEventListener("click", retry, { once: true });
  }

  function truncate(str, max) {
    if (!str || str.length <= max) return str;
    return str.slice(0, Math.max(8, max - 1)) + "…";
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function svgEl(name, attrs = {}) {
    const el = document.createElementNS(SVG_NS, name);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  }

  function isTypingTarget(target) {
    return target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);
  }

  /* ------------------------------------------------------------------------
     Theme & Mobile Nav
     ------------------------------------------------------------------------ */
  function initTheme() {
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
    const saved = localStorage.getItem("dashaun-cloud-theme");
    applyTheme(saved || (systemDark.matches ? "dark" : "light"));

    systemDark.addEventListener("change", (e) => {
      if (!localStorage.getItem("dashaun-cloud-theme")) applyTheme(e.matches ? "dark" : "light");
    });

    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme") || "light";
        const next = current === "dark" ? "light" : "dark";
        localStorage.setItem("dashaun-cloud-theme", next);
        applyTheme(next);
      });
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
    });
  }

  function initMobileNav() {
    const toggle = document.querySelector("[data-nav-toggle]");
    const nav = document.querySelector("[data-site-nav]");
    if (!toggle || !nav) return;
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
  }

  /* ------------------------------------------------------------------------
     Master Connected Interactive Topology
     ------------------------------------------------------------------------ */
  const LEGEND = [
    { type: "ingress", label: "Public request path", text: "HTTPS from Cloudflare to Cloud Foundry apps" },
    { type: "ai", label: "AI request path", text: "Clients to local models through AgentGateway" },
    { type: "telemetry", label: "Telemetry", text: "Metrics, logs, and traces into Grafana" },
    { type: "quality", label: "Code quality", text: "CI and remediation into SonarQube" },
    { type: "planned", label: "Planned", text: "Failover between failure domains, not live yet" }
  ];

  const GLOSSARY = [
    ["KIND", "Kubernetes in Docker: a Kubernetes cluster running as containers on one host."],
    ["LGTM", "Loki, Grafana, Tempo, and Mimir: logs, dashboards, traces, and metrics."],
    ["Failure domain", "A set of hardware that can fail without taking the other one down."]
  ];

  async function initTopologyStudio() {
    const studio = document.querySelector("[data-topology-studio]");
    if (!studio) return;

    const canvasEl = studio.querySelector("[data-topology-canvas]");
    const dataUrl = studio.getAttribute("data-topology-url") || "/data/topology.json";
    let data;
    try {
      data = await fetchJson(dataUrl);
    } catch {
      const captionEl = studio.querySelector("[data-flow-caption]");
      if (captionEl) captionEl.textContent = "Diagram unavailable right now.";
      const inspectorEl = studio.querySelector("[data-inspector]");
      if (inspectorEl) inspectorEl.innerHTML = `<p>Component details appear here once the diagram loads.</p>`;
      renderLoadError(
        canvasEl,
        "The architecture diagram didn't load. Check your connection and try again. Each environment is also described below.",
        initTopologyStudio
      );
      return;
    }

    renderHeroMeta(data);

    const tabsEl = studio.querySelector("[data-flow-tabs]");
    const captionEl = studio.querySelector("[data-flow-caption]");
    const inspectorEl = studio.querySelector("[data-inspector]");
    const statusEl = studio.querySelector("[data-topology-status]");
    const pauseBtn = studio.querySelector("[data-anim-toggle]");
    const presentBtn = studio.querySelector("[data-present-toggle]");
    const stageEl = studio.querySelector("[data-topology-stage]");

    const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
    const flowIds = data.flows.map((f) => f.id);
    const readingOrder = (data.readingOrder || data.nodes.map((n) => n.id)).filter((id) => nodeMap.has(id));

    const initial = new URLSearchParams(location.hash.slice(1));
    let activeFlow = flowIds.includes(initial.get("flow")) ? initial.get("flow") : "all";
    let selectedId = nodeMap.has(initial.get("node")) ? initial.get("node") : null;
    let hoveredId = null;
    let focusedId = null;
    let paused = reducedMotion.matches;

    /* Flow tabs double as the line legend */
    tabsEl.innerHTML = "";
    data.flows.forEach((flow, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "flow-tab";
      btn.dataset.flow = flow.id;
      btn.title = `Shortcut: ${i + 1}`;
      btn.innerHTML = `${flow.id === "all" ? "" : `<span class="flow-swatch" data-type="${flow.id}" aria-hidden="true"></span>`}${escapeHtml(flow.label)}`;
      btn.addEventListener("click", () => setFlow(flow.id));
      tabsEl.appendChild(btn);
    });

    /* SVG canvas */
    const svg = svgEl("svg", {
      viewBox: "24 44 1156 620",
      class: "topology-svg",
      role: "group",
      "aria-label": `Architecture diagram with ${data.nodes.length} components. Select a component to see its details and connections.`
    });

    const defs = svgEl("defs");
    LEGEND.forEach(({ type }) => {
      const marker = svgEl("marker", {
        id: `arrow-${type}`,
        viewBox: "0 0 10 10",
        refX: "8",
        refY: "5",
        markerWidth: "6",
        markerHeight: "6",
        orient: "auto-start-reverse"
      });
      marker.appendChild(svgEl("path", { d: "M 0 1.5 L 8.5 5 L 0 8.5 z", class: "topo-arrow", "data-type": type }));
      defs.appendChild(marker);
    });
    svg.appendChild(defs);

    const zonesLayer = svgEl("g");
    const linksLayer = svgEl("g");
    const nodesLayer = svgEl("g");
    const labelsLayer = svgEl("g", { class: "topo-link-labels", "aria-hidden": "true" });
    svg.append(zonesLayer, linksLayer, nodesLayer, labelsLayer);

    const nodeEls = new Map();
    const zoneRects = new Map();
    const linkEls = new Map();

    // Zone frames sit underneath everything; their labels are focusable and sit above the links.
    data.nodes
      .filter((n) => n.isContainer)
      .forEach((node) => {
        const rect = svgEl("rect", {
          x: node.x,
          y: node.y,
          width: node.w,
          height: node.h,
          rx: "14",
          class: "topo-zone-box",
          "data-category": node.category
        });
        rect.addEventListener("click", (e) => {
          e.stopPropagation();
          selectNode(node.id, "canvas");
        });
        zonesLayer.appendChild(rect);
        zoneRects.set(node.id, rect);
      });

    data.links.forEach((link, index) => {
      const g = svgEl("g", { class: "topo-link-group", "data-id": link.id });
      const base = svgEl("path", {
        id: `path-${link.id}`,
        d: link.path,
        class: "topo-link-base",
        "data-type": link.type,
        "marker-end": `url(#arrow-${link.type})`
      });
      const flow = svgEl("path", { d: link.path, class: "topo-link-flow", "data-type": link.type });
      const packet = svgEl("circle", { r: link.dashed ? "3.2" : "4", class: "topo-packet", "data-type": link.type });
      const anim = svgEl("animateMotion", {
        dur: link.dashed ? "4.6s" : `${2.4 + (index % 4) * 0.45}s`,
        repeatCount: "indefinite",
        begin: `${(index % 5) * 0.35}s`
      });
      const mpath = svgEl("mpath", { href: `#path-${link.id}` });
      anim.appendChild(mpath);
      packet.appendChild(anim);
      const title = svgEl("title");
      title.textContent = link.label;
      g.append(title, base, flow, packet);
      linksLayer.appendChild(g);
      linkEls.set(link.id, { el: g, link, packet, base, label: null });
    });

    // Focusable components, appended in request-path reading order for keyboard users.
    readingOrder.forEach((id) => {
      const node = nodeMap.get(id);
      const g = svgEl("g", {
        class: node.isContainer ? "topo-node topo-zone" : "topo-node",
        "data-id": node.id,
        "data-category": node.category,
        tabindex: "0",
        role: "button",
        "aria-label": `${node.label}${node.status === "construction" ? " (under construction)" : ""}`
      });

      if (node.isContainer) {
        const labelW = Math.min(node.w - 32, node.label.length * 8.4 + 16);
        g.append(
          svgEl("rect", { x: node.x + 8, y: node.y + 6, width: labelW, height: 28, rx: "6", class: "topo-zone-hit" }),
          Object.assign(svgEl("text", { x: node.x + 16, y: node.y + 25, class: "topo-container-label" }), {
            textContent: node.label
          }),
          Object.assign(
            svgEl("text", { x: node.x + node.w - 14, y: node.y + 24, "text-anchor": "end", class: "topo-container-tag" }),
            { textContent: node.status === "live" ? "LIVE" : "UNDER CONSTRUCTION" }
          )
        );
      } else {
        const sub = node.canvasSub || truncate((node.endpoints && node.endpoints[0]) || "", Math.floor((node.w - 28) / 7.3));
        g.append(
          svgEl("rect", { x: node.x, y: node.y, width: node.w, height: node.h, rx: "10", class: "topo-node-rect" }),
          Object.assign(svgEl("text", { x: node.x + 14, y: node.y + 29, class: "topo-node-title" }), {
            textContent: node.shortLabel || node.label
          }),
          Object.assign(svgEl("text", { x: node.x + 14, y: node.y + 50, class: "topo-node-sub" }), { textContent: sub })
        );
        if (node.status === "construction") {
          g.append(
            svgEl("circle", { cx: node.x + node.w - 16, cy: node.y + 19, r: "4.5", class: "topo-status-dot" }),
            Object.assign(svgEl("text", { x: node.x + 14, y: node.y + node.h - 14, class: "topo-node-sub topo-construction-label" }), {
              textContent: "UNDER CONSTRUCTION"
            })
          );
        }
      }

      bindNodeEvents(g, node.id);
      nodesLayer.appendChild(g);
      nodeEls.set(node.id, g);
    });

    svg.addEventListener("click", () => {
      if (selectedId) clearSelection();
    });

    canvasEl.innerHTML = "";
    canvasEl.appendChild(svg);

    // Link labels need the rendered path geometry, so they are placed after the SVG is in the DOM.
    linkEls.forEach((entry) => {
      // Hand-placed positions keep labels out of zone titles; fall back to the path midpoint.
      let [lx, ly, anchor] = entry.link.labelAt || [];
      if (lx === undefined) {
        const pt = entry.base.getPointAtLength(entry.base.getTotalLength() / 2);
        [lx, ly, anchor] = [pt.x, pt.y + 4, "middle"];
      }
      const text = svgEl("text", {
        x: Number(lx).toFixed(1),
        y: Number(ly).toFixed(1),
        "text-anchor": anchor || "middle",
        class: "topo-link-label",
        "data-type": entry.link.type
      });
      text.textContent = entry.link.canvasLabel || entry.link.label;
      labelsLayer.appendChild(text);
      entry.label = text;
    });

    /* Interaction */
    function bindNodeEvents(el, id) {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        selectNode(id, "canvas");
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectNode(id, "canvas");
        }
      });
      el.addEventListener("mouseenter", () => {
        hoveredId = id;
        applyHighlighting();
      });
      el.addEventListener("mouseleave", () => {
        hoveredId = null;
        applyHighlighting();
      });
      el.addEventListener("focus", () => {
        focusedId = id;
        applyHighlighting();
      });
      el.addEventListener("blur", () => {
        focusedId = null;
        applyHighlighting();
      });
    }

    function setFlow(id) {
      activeFlow = id;
      updateFlowUi();
      applyHighlighting();
      syncHash();
      const flow = data.flows.find((f) => f.id === id);
      announce(`${flow.label} view`);
    }

    function updateFlowUi() {
      tabsEl.querySelectorAll(".flow-tab").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.flow === activeFlow)));
      inspectorEl.querySelectorAll("[data-legend-flow]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.legendFlow === activeFlow))
      );
      const flow = data.flows.find((f) => f.id === activeFlow);
      if (captionEl && flow) captionEl.textContent = flow.description;
    }

    function applyHighlighting() {
      const focusId = hoveredId ?? focusedId ?? selectedId;
      const showLabels = Boolean(focusId) || activeFlow !== "all";
      const activeNodes = new Set();
      const activeLinks = new Set();

      data.links.forEach((l) => {
        const inFlow = activeFlow === "all" || l.flows.includes(activeFlow);
        const touchesFocus = !focusId || l.from === focusId || l.to === focusId;
        if (inFlow && touchesFocus) {
          activeLinks.add(l.id);
          activeNodes.add(l.from);
          activeNodes.add(l.to);
        }
      });
      if (focusId) activeNodes.add(focusId);

      linkEls.forEach(({ el, packet, label }, id) => {
        const on = activeLinks.has(id);
        el.classList.toggle("is-dimmed", !on);
        packet.style.display = on && !paused ? "" : "none";
        if (label) label.classList.toggle("is-visible", on && showLabels);
      });

      nodeEls.forEach((el, id) => {
        const node = nodeMap.get(id);
        const selected = id === selectedId;
        el.classList.toggle("is-selected", selected);
        el.setAttribute("aria-pressed", String(selected));
        if (zoneRects.has(id)) zoneRects.get(id).classList.toggle("is-selected", selected);
        const dim = !node.isContainer && !(activeFlow === "all" && !focusId) && !activeNodes.has(id);
        el.classList.toggle("is-dimmed", dim);
      });
    }

    function announce(message) {
      if (statusEl) statusEl.textContent = message;
    }

    function syncHash() {
      const params = new URLSearchParams();
      if (activeFlow !== "all") params.set("flow", activeFlow);
      if (selectedId) params.set("node", selectedId);
      const hash = params.toString();
      history.replaceState(null, "", hash ? `#${hash}` : location.pathname + location.search);
    }

    function pulse(id) {
      const el = nodeEls.get(id);
      if (!el || reducedMotion.matches) return;
      el.classList.remove("is-pulsing");
      void el.getBBox();
      el.classList.add("is-pulsing");
      el.addEventListener("animationend", () => el.classList.remove("is-pulsing"), { once: true });
    }

    function selectNode(id, source) {
      if (!nodeMap.has(id)) return;
      selectedId = id;
      renderInspector(id);
      applyHighlighting();
      syncHash();
      pulse(id);
      const node = nodeMap.get(id);
      const count = data.links.filter((l) => l.from === id || l.to === id).length;
      announce(`${node.label} selected, ${count} connection${count === 1 ? "" : "s"}.`);

      if (source === "hop") {
        inspectorEl.querySelector(".inspector-title")?.focus({ preventScroll: true });
      }
      if ((source === "canvas" || source === "hop") && narrowScreen.matches && studio.getAttribute("data-presenting") !== "true") {
        inspectorEl.scrollIntoView({ block: "start", behavior: reducedMotion.matches ? "auto" : "smooth" });
      }
    }

    function clearSelection() {
      selectedId = null;
      renderOverview();
      applyHighlighting();
      syncHash();
      announce("Selection cleared. Showing how to read the diagram.");
    }

    function renderOverview() {
      const legendHtml = LEGEND.map(
        (item) => `
          <li>
            <button type="button" class="legend-item" data-legend-flow="${item.type}" aria-pressed="${activeFlow === item.type}">
              <span class="flow-swatch" data-type="${item.type}" aria-hidden="true"></span>
              <span><strong>${escapeHtml(item.label)}</strong><span class="legend-text">${escapeHtml(item.text)}</span></span>
            </button>
          </li>`
      ).join("");

      const glossaryHtml = GLOSSARY.map(
        ([term, def]) => `<div><dt>${escapeHtml(term)}</dt><dd>${escapeHtml(def)}</dd></div>`
      ).join("");

      inspectorEl.innerHTML = `
        <div class="inspector-header">
          <h2 class="inspector-title" tabindex="-1">How to read this diagram</h2>
          <p class="inspector-summary">Each box is a part of the lab. Lines show how requests and data move between them. Dashed amber boxes are still being built.</p>
        </div>
        <div class="inspector-section">
          <h3 class="inspector-heading">Line colors</h3>
          <ul class="legend-list">${legendHtml}</ul>
        </div>
        <div class="inspector-section">
          <h3 class="inspector-heading">Terms</h3>
          <dl class="glossary">${glossaryHtml}</dl>
        </div>
        <div class="inspector-section only-keyboard">
          <h3 class="inspector-heading">Shortcuts</h3>
          <dl class="shortcut-list">
            <div><dt><kbd>1</kbd>–<kbd>${data.flows.length}</kbd></dt><dd>Switch path view</dd></div>
            <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Step through components</dd></div>
            <div><dt><kbd>Esc</kbd></dt><dd>Clear selection or leave presentation</dd></div>
            <div><dt><kbd>P</kbd></dt><dd>Present full screen</dd></div>
          </dl>
        </div>`;

      inspectorEl.querySelectorAll("[data-legend-flow]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.legendFlow;
          setFlow(activeFlow === id ? "all" : id);
        });
      });
    }

    function renderInspector(id) {
      const node = nodeMap.get(id);
      if (!node || !inspectorEl) return;

      const statusBadge =
        node.status === "live"
          ? `<span class="badge badge-live">Live</span>`
          : `<span class="badge badge-construction">Under Construction</span>`;

      const connections = [
        ...data.links.filter((l) => l.to === id).map((l) => ({ dir: "In", peer: l.from, link: l })),
        ...data.links.filter((l) => l.from === id).map((l) => ({ dir: "Out", peer: l.to, link: l }))
      ];

      const connHtml = connections
        .map(({ dir, peer, link }) => {
          const peerNode = nodeMap.get(peer);
          if (!peerNode) return "";
          return `
            <li>
              <button type="button" class="conn-chip" data-jump="${peerNode.id}">
                <span class="flow-swatch" data-type="${link.type}" aria-hidden="true"></span>
                <span class="conn-text">
                  <span class="conn-peer"><span class="conn-dir">${dir === "In" ? "From" : "To"}</span> ${escapeHtml(peerNode.shortLabel || peerNode.label)}</span>
                  <span class="conn-label">${escapeHtml(link.label)}</span>
                </span>
              </button>
            </li>`;
        })
        .join("");

      inspectorEl.innerHTML = `
        <div class="inspector-header">
          <button type="button" class="inspector-back" data-clear>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
            How to read this diagram
          </button>
          <div class="inspector-title-row">
            <h2 class="inspector-title" tabindex="-1">${escapeHtml(node.label)}</h2>
            ${statusBadge}
          </div>
          <div class="inspector-boundary">${escapeHtml(node.boundary)}</div>
          <p class="inspector-summary">${escapeHtml(node.summary)}</p>
        </div>

        <div class="inspector-section">
          <h3 class="inspector-heading">Endpoints &amp; Scope</h3>
          <ul class="endpoint-list">${(node.endpoints || []).map((ep) => `<li>${escapeHtml(ep)}</li>`).join("")}</ul>
        </div>

        <div class="inspector-section">
          <h3 class="inspector-heading">Architecture Details</h3>
          <ul class="detail-bullets">${(node.details || []).map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>
        </div>

        ${
          connHtml
            ? `<div class="inspector-section">
                <h3 class="inspector-heading">Connections</h3>
                <ul class="connection-chips">${connHtml}</ul>
              </div>`
            : ""
        }

        ${
          node.deepLink
            ? `<div class="inspector-footer">
                <a class="btn btn-primary btn-sm" href="${node.deepLink}">Drill Down &rarr;</a>
              </div>`
            : ""
        }
      `;

      inspectorEl.querySelector("[data-clear]").addEventListener("click", () => {
        clearSelection();
        inspectorEl.querySelector(".inspector-title")?.focus({ preventScroll: true });
      });
      inspectorEl.querySelectorAll("[data-jump]").forEach((btn) => {
        btn.addEventListener("click", () => selectNode(btn.getAttribute("data-jump"), "hop"));
      });
    }

    /* Pause / resume */
    function syncPause() {
      pauseBtn.textContent = paused ? "Resume Flow" : "Pause Flow";
      pauseBtn.setAttribute("aria-pressed", String(paused));
      studio.setAttribute("data-paused", String(paused));
      applyHighlighting();
    }
    if (pauseBtn) {
      pauseBtn.addEventListener("click", () => {
        paused = !paused;
        syncPause();
      });
    }

    /* Presentation mode: real fullscreen where the browser allows it, CSS overlay otherwise */
    const isPresenting = () => studio.getAttribute("data-presenting") === "true";

    function setPresenting(on) {
      studio.setAttribute("data-presenting", String(on));
      document.body.style.overflow = on ? "hidden" : "";
      if (presentBtn) {
        presentBtn.textContent = on ? "Exit Presentation" : "Present";
        presentBtn.setAttribute("aria-pressed", String(on));
      }
      if (on && studio.requestFullscreen && !document.fullscreenElement) {
        studio.requestFullscreen().catch(() => {});
      } else if (!on && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    }

    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement && isPresenting()) setPresenting(false);
    });

    presentBtn?.addEventListener("click", () => setPresenting(!isPresenting()));

    function stepNode(delta) {
      const current = focusedId ?? selectedId;
      const idx = current ? readingOrder.indexOf(current) : -1;
      const next = readingOrder[(idx + delta + readingOrder.length) % readingOrder.length];
      selectNode(next, "keys");
      nodeEls.get(next)?.focus({ preventScroll: true });
    }

    document.addEventListener("keydown", (e) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const inStudio = studio.contains(document.activeElement) || isPresenting();
      const inCanvas = canvasEl.contains(document.activeElement) || isPresenting();

      if (e.key === "Escape") {
        if (isPresenting()) setPresenting(false);
        else if (selectedId && inStudio) clearSelection();
      } else if (e.key === "p" || e.key === "P") {
        setPresenting(!isPresenting());
      } else if (/^[1-9]$/.test(e.key) && Number(e.key) <= data.flows.length) {
        setFlow(data.flows[Number(e.key) - 1].id);
      } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && inCanvas) {
        e.preventDefault();
        stepNode(e.key === "ArrowRight" ? 1 : -1);
      }
    });

    /* Mobile: show a pan cue until the visitor scrolls the canvas */
    if (stageEl) {
      const updateScrollCue = () => {
        const scrollable = canvasEl.scrollWidth > canvasEl.clientWidth + 4;
        const atEnd = canvasEl.scrollLeft + canvasEl.clientWidth >= canvasEl.scrollWidth - 4;
        stageEl.toggleAttribute("data-scrollable", scrollable && !atEnd);
        if (canvasEl.scrollLeft > 24) stageEl.setAttribute("data-panned", "");
      };
      canvasEl.addEventListener("scroll", updateScrollCue, { passive: true });
      window.addEventListener("resize", updateScrollCue);
      updateScrollCue();
    }

    if (pauseBtn) syncPause();
    if (selectedId) renderInspector(selectedId);
    else renderOverview();
    updateFlowUi();
    applyHighlighting();
  }

  function renderHeroMeta(data) {
    const meta = document.querySelector("[data-topology-meta]");
    if (!meta) return;
    const envs = data.nodes.filter((n) => n.environment);
    const live = envs.filter((n) => n.status === "live").length;
    const building = envs.length - live;
    meta.querySelector("[data-meta-live]").textContent = `${live} environment${live === 1 ? "" : "s"} live`;
    meta.querySelector("[data-meta-building]").textContent = `${building} under construction`;
    const time = meta.querySelector("[data-meta-updated]");
    time.textContent = data.updated;
    time.setAttribute("datetime", data.updated);
    meta.hidden = false;
  }

  /* ------------------------------------------------------------------------
     Automation Environment Interactive Cutaway
     ------------------------------------------------------------------------ */
  async function initCutaway() {
    const container = document.querySelector("[data-automation-cutaway]");
    if (!container) return;
    const detailPanel = container.querySelector("[data-cutaway-inspector]");

    let data;
    try {
      data = await fetchJson("/data/topology.json");
    } catch {
      renderLoadError(detailPanel, "Component details didn't load. Check your connection and try again.", initCutaway);
      return;
    }
    const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
    const buttons = container.querySelectorAll("[data-cutaway-node]");

    function renderCutawayDetail(id) {
      const node = nodeMap.get(id);
      if (!node || !detailPanel) return;

      buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-cutaway-node") === id)));

      detailPanel.innerHTML = `
        <div class="inspector-header">
          <div class="inspector-title-row">
            <h3 class="inspector-title">${escapeHtml(node.label)}</h3>
            <span class="badge badge-live">Live</span>
          </div>
          <div class="inspector-boundary">${escapeHtml(node.boundary)}</div>
          <p class="inspector-summary">${escapeHtml(node.summary)}</p>
        </div>
        <div class="inspector-section">
          <h4 class="inspector-heading">Endpoints &amp; Scope</h4>
          <ul class="endpoint-list">
            ${(node.endpoints || []).map((e) => `<li>${escapeHtml(e)}</li>`).join("")}
          </ul>
        </div>
        <div class="inspector-section">
          <h4 class="inspector-heading">How It Works</h4>
          <ul class="detail-bullets">
            ${(node.details || []).map((d) => `<li>${escapeHtml(d)}</li>`).join("")}
          </ul>
        </div>
      `;
    }

    buttons.forEach((btn) => {
      btn.addEventListener("click", () => renderCutawayDetail(btn.getAttribute("data-cutaway-node")));
    });

    renderCutawayDetail("physical-host");
  }

  /* ------------------------------------------------------------------------
     AI Infrastructure: Accelerators + Model Catalog (table or compact cards)
     ------------------------------------------------------------------------ */
  async function initModelCatalog() {
    const root = document.querySelector("[data-models-root]");
    if (!root) return;

    const tbodyEl = root.querySelector("[data-model-tbody]");
    const cardsEl = root.querySelector("[data-model-cards]");

    let data;
    try {
      data = await fetchJson("/data/models.json");
    } catch {
      const message = "The model list didn't load. Check your connection and try again.";
      if (cardsEl) renderLoadError(cardsEl, message, initModelCatalog);
      if (tbodyEl) {
        tbodyEl.innerHTML = `<tr><td colspan="5" data-error-cell></td></tr>`;
        renderLoadError(tbodyEl.querySelector("[data-error-cell]"), message, initModelCatalog);
      }
      return;
    }

    const accelEl = root.querySelector("[data-accelerators]");
    const filtersEl = root.querySelector("[data-model-filters]");
    const searchEl = root.querySelector("[data-model-search]");
    const countEl = root.querySelector("[data-model-count]");

    if (accelEl) {
      accelEl.innerHTML = data.accelerators
        .map(
          (a) => `
          <article class="accelerator-item">
            <div class="env-panel-top">
              <h3>${escapeHtml(a.name)}</h3>
              <span class="badge badge-ai">${escapeHtml(a.vendor)}</span>
            </div>
            <div class="accelerator-arch">${escapeHtml(a.architecture)}</div>
            <p style="margin:0;font-size:0.92rem;">${escapeHtml(a.role)}</p>
            <div class="env-spec-row">
              <span class="spec-chip">${escapeHtml(a.runtime)}</span>
              ${a.tags.map((t) => `<span class="spec-chip">${escapeHtml(t)}</span>`).join("")}
            </div>
          </article>
        `
        )
        .join("");
    }

    const copyButton = (id) => `<button type="button" class="copy-btn" data-copy="${escapeHtml(id)}" aria-label="Copy model ID ${escapeHtml(id)}">Copy</button>`;

    function bindCopy(scope) {
      scope.querySelectorAll("[data-copy]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(btn.getAttribute("data-copy"));
            btn.textContent = "Copied";
          } catch {
            btn.textContent = "Select and copy";
          }
          setTimeout(() => (btn.textContent = "Copy"), 1600);
        });
      });
    }

    // Compact home-page variant: a few cards plus a link to the full table.
    if (cardsEl) {
      const limit = Number(root.getAttribute("data-model-limit") || 4);
      const shown = data.models.slice(0, limit);
      cardsEl.innerHTML = shown
        .map(
          (m) => `
          <article class="model-card">
            <div class="model-card-head">
              <h3>${escapeHtml(m.displayName)}</h3>
              <span class="spec-chip">${escapeHtml(m.provider)}</span>
            </div>
            <div class="model-id-cell"><code>${escapeHtml(m.id)}</code>${copyButton(m.id)}</div>
            <p class="model-card-meta">${escapeHtml(m.acceleratorType)}</p>
            <p class="model-card-role">${escapeHtml(m.role)}</p>
          </article>`
        )
        .join("");
      bindCopy(cardsEl);
      const allLink = root.querySelector("[data-model-all]");
      if (allLink) allLink.textContent = `See all ${data.models.length} models →`;
      if (countEl) countEl.textContent = `Showing ${shown.length} of ${data.models.length}`;
    }

    if (!tbodyEl) return;

    // Copies the whole catalog, whatever filter is active. Rich editors and
    // spreadsheets take the HTML table; plain-text targets get Markdown.
    const copyTableBtn = root.querySelector("[data-model-copy-table]");
    if (copyTableBtn) {
      const headers = ["Model", "Gateway ID", "Serving Engine", "Accelerator Type", "Capabilities", "Primary Role"];
      const rows = data.models.map((m) => [m.displayName, m.id, m.provider, m.acceleratorType, m.capabilities.join(", "), m.role]);
      const mdRow = (cells) => `| ${cells.map((c) => String(c).replace(/\|/g, "\\|")).join(" | ")} |`;
      const markdown = [mdRow(headers), mdRow(headers.map(() => "---")), ...rows.map(mdRow)].join("\n");
      const htmlRow = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join("")}</tr>`;
      const html = `<table><thead>${htmlRow(headers, "th")}</thead><tbody>${rows.map((r) => htmlRow(r, "td")).join("")}</tbody></table>`;

      copyTableBtn.addEventListener("click", async () => {
        try {
          if (window.ClipboardItem && navigator.clipboard.write) {
            await navigator.clipboard.write([
              new ClipboardItem({
                "text/plain": new Blob([markdown], { type: "text/plain" }),
                "text/html": new Blob([html], { type: "text/html" }),
              }),
            ]);
          } else {
            await navigator.clipboard.writeText(markdown);
          }
          copyTableBtn.textContent = "Copied";
        } catch {
          copyTableBtn.textContent = "Copy failed";
        }
        setTimeout(() => (copyTableBtn.textContent = "Copy table"), 1600);
      });
      copyTableBtn.hidden = false;
    }

    const allCaps = ["all", ...new Set(data.models.flatMap((m) => m.capabilities))];
    let activeCap = "all";
    let query = "";

    if (filtersEl) {
      filtersEl.innerHTML = "";
      allCaps.forEach((cap) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "flow-tab";
        btn.textContent = cap === "all" ? "All Models" : cap.charAt(0).toUpperCase() + cap.slice(1);
        btn.setAttribute("aria-pressed", String(cap === activeCap));
        btn.addEventListener("click", () => {
          activeCap = cap;
          filtersEl.querySelectorAll(".flow-tab").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
          renderRows();
        });
        filtersEl.appendChild(btn);
      });
    }

    searchEl?.addEventListener("input", (e) => {
      query = e.target.value.trim().toLowerCase();
      renderRows();
    });

    function renderRows() {
      const filtered = data.models.filter((m) => {
        const matchCap = activeCap === "all" || m.capabilities.includes(activeCap);
        const hay = `${m.id} ${m.displayName} ${m.provider} ${m.acceleratorType} ${m.role}`.toLowerCase();
        return matchCap && (!query || hay.includes(query));
      });

      if (countEl) countEl.textContent = `${filtered.length} of ${data.models.length} models`;

      if (!filtered.length) {
        tbodyEl.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:2rem;color:var(--ink-muted);">No models match that filter. Try another capability or clear the search.</td></tr>`;
        return;
      }

      tbodyEl.innerHTML = filtered
        .map(
          (m) => `
          <tr>
            <td>
              <div class="model-id-cell"><strong>${escapeHtml(m.displayName)}</strong></div>
              <div class="model-id-cell" style="margin-top:0.25rem;"><code>${escapeHtml(m.id)}</code>${copyButton(m.id)}</div>
            </td>
            <td><span class="spec-chip">${escapeHtml(m.provider)}</span></td>
            <td>${escapeHtml(m.acceleratorType)}</td>
            <td>
              <div class="env-spec-row">
                ${m.capabilities.map((c) => `<span class="spec-chip">${escapeHtml(c)}</span>`).join("")}
              </div>
            </td>
            <td style="color:var(--ink-muted);">${escapeHtml(m.role)}</td>
          </tr>
        `
        )
        .join("");
      bindCopy(tbodyEl);
    }

    renderRows();
  }

  /* ------------------------------------------------------------------------
     Roadmap Renderer
     ------------------------------------------------------------------------ */
  async function initRoadmap() {
    const root = document.querySelector("[data-roadmap-root]");
    if (!root) return;

    let data;
    try {
      data = await fetchJson("/data/roadmap.json");
    } catch {
      renderLoadError(root, "The roadmap didn't load. Check your connection and try again.", initRoadmap);
      return;
    }

    const badgeFor = (status) => {
      if (status === "complete") return `<span class="badge badge-live">Live</span>`;
      if (status === "active") return `<span class="badge badge-construction">In Progress</span>`;
      return `<span class="badge badge-automation">Planned</span>`;
    };

    root.innerHTML = data.phases
      .map(
        (phase) => `
        <section class="roadmap-phase">
          <div class="env-panel-top">
            <h3>${escapeHtml(phase.title)}</h3>
            ${badgeFor(phase.status)}
          </div>
          <p style="margin:0;font-size:0.94rem;">${escapeHtml(phase.summary)}</p>
          <ul class="roadmap-list">
            ${phase.items
              .map(
                (item) => `
                <li class="roadmap-item">
                  <div class="roadmap-item-head">
                    <h4>${escapeHtml(item.title)}</h4>
                    <span class="spec-chip">${escapeHtml(item.environment)}</span>
                  </div>
                  <p>${escapeHtml(item.detail)}</p>
                </li>
              `
              )
              .join("")}
          </ul>
        </section>
      `
      )
      .join("");
  }

  /* ------------------------------------------------------------------------
     Hardware Photo Gallery + Lightbox
     Placeholder slots are maintainer-only: add ?drafts to the URL to see them.
     ------------------------------------------------------------------------ */
  async function initGallery() {
    const root = document.querySelector("[data-gallery-root]");
    if (!root) return;
    const section = root.closest("[data-gallery-section]");
    const limit = Number(root.getAttribute("data-gallery-limit") || 0);

    let data;
    try {
      data = await fetchJson("/data/gallery.json");
    } catch {
      if (section && limit > 0) section.hidden = true;
      else renderLoadError(root, "The photo gallery didn't load. Check your connection and try again.", initGallery);
      return;
    }

    const showDrafts = new URLSearchParams(location.search).has("drafts");
    const visible = data.items.filter((item) => showDrafts || (item.status === "published" && item.src));
    const items = limit > 0 ? visible.slice(0, limit) : visible;

    if (!items.length) {
      if (section && limit > 0) {
        section.hidden = true;
      } else {
        root.innerHTML = `
          <div class="gallery-empty">
            <strong>Photos are on the way.</strong>
            <p>Each one is scrubbed of location data, serial numbers, and network labels before it goes up. In the meantime, the <a href="/">architecture diagram</a> shows how every piece connects.</p>
          </div>`;
      }
      return;
    }
    if (section) section.hidden = false;

    const dialog = document.querySelector("[data-lightbox]");
    // The viewer image is created on first use so the closed dialog never holds an empty <img>.
    let dialogImg = dialog?.querySelector("img");
    if (dialog && !dialogImg) {
      dialogImg = document.createElement("img");
      dialog.querySelector(".lightbox-inner")?.prepend(dialogImg);
    }
    const dialogTitle = dialog?.querySelector("[data-lightbox-title]");
    const dialogClose = dialog?.querySelector("[data-lightbox-close]");

    if (dialogClose && dialog && !dialog.dataset.bound) {
      dialog.dataset.bound = "true";
      dialogClose.addEventListener("click", () => dialog.close());
      dialog.addEventListener("click", (e) => {
        if (e.target === dialog) dialog.close();
      });
    }

    root.innerHTML = items
      .map((item) => {
        const hasPhoto = item.status === "published" && item.src;
        return `
          <article class="gallery-card">
            <div class="gallery-media ${hasPhoto ? "has-photo" : ""}">
              ${
                hasPhoto
                  ? `<img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.alt)}"${item.width ? ` width="${Number(item.width)}" height="${Number(item.height)}"` : ""}${item.position ? ` style="object-position:${escapeHtml(item.position)}"` : ""} loading="lazy" data-zoom-src="${escapeHtml(item.src)}" data-zoom-title="${escapeHtml(item.title)}">`
                  : `<div class="gallery-placeholder">
                      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
                        <rect x="3" y="5" width="18" height="14" rx="2"/>
                        <circle cx="9" cy="10" r="1.5"/>
                        <path d="M21 15l-5-5-6 6-2-2-5 5"/>
                      </svg>
                      <strong>Draft slot (only visible with ?drafts)</strong>
                      <span style="font-size:0.84rem;">${escapeHtml(item.slotHint)}</span>
                    </div>`
              }
            </div>
            <div class="gallery-body">
              <div class="env-panel-top">
                <h3>${escapeHtml(item.title)}</h3>
                <span class="spec-chip">${escapeHtml(item.environment)}</span>
              </div>
              <p>${escapeHtml(item.caption)}</p>
            </div>
          </article>
        `;
      })
      .join("");

    if (dialog && dialogImg) {
      root.querySelectorAll("[data-zoom-src]").forEach((img) => {
        img.addEventListener("click", () => {
          dialogImg.src = img.getAttribute("data-zoom-src");
          dialogImg.alt = img.alt;
          if (dialogTitle) dialogTitle.textContent = img.getAttribute("data-zoom-title") || "";
          dialog.showModal();
        });
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initMobileNav();
    initTopologyStudio();
    initCutaway();
    initModelCatalog();
    initRoadmap();
    initGallery();
  });
})();
