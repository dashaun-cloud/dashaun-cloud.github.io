/* ==========================================================================
   dashaun.cloud - Interactive Topology, Drill-Down, Model Catalog & Gallery
   Pure ES2022, zero build step, deterministic static rendering.
   ========================================================================== */

(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";

  /* ------------------------------------------------------------------------
     Theme & Mobile Nav
     ------------------------------------------------------------------------ */
  function initTheme() {
    const saved = localStorage.getItem("dashaun-cloud-theme");
    const preferred = saved || "light";
    applyTheme(preferred);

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
    document.querySelectorAll("[data-theme-label]").forEach((el) => {
      el.textContent = theme === "dark" ? "Light Mode" : "Dark Mode";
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
  async function initTopologyStudio() {
    const studio = document.querySelector("[data-topology-studio]");
    if (!studio) return;

    const dataUrl = studio.getAttribute("data-topology-url") || "/data/topology.json";
    let data;
    try {
      const res = await fetch(dataUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch (err) {
      const canvas = studio.querySelector("[data-topology-canvas]");
      if (canvas) {
        canvas.innerHTML = `<p style="padding:1.5rem">Unable to load topology manifest (${err.message}).</p>`;
      }
      return;
    }

    const tabsEl = studio.querySelector("[data-flow-tabs]");
    const captionEl = studio.querySelector("[data-flow-caption]");
    const canvasEl = studio.querySelector("[data-topology-canvas]");
    const inspectorEl = studio.querySelector("[data-inspector]");
    const pauseBtn = studio.querySelector("[data-anim-toggle]");
    const presentBtn = studio.querySelector("[data-present-toggle]");

    const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
    let activeFlow = "all";
    let selectedId = "cloud-foundry";
    let hoveredId = null;
    let paused = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (paused) studio.setAttribute("data-paused", "true");

    // Build flow filter tabs
    tabsEl.innerHTML = "";
    data.flows.forEach((flow) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "flow-tab";
      btn.textContent = flow.label;
      btn.setAttribute("aria-pressed", String(flow.id === activeFlow));
      btn.addEventListener("click", () => {
        activeFlow = flow.id;
        tabsEl.querySelectorAll(".flow-tab").forEach((b) =>
          b.setAttribute("aria-pressed", String(b === btn))
        );
        updateCaption();
        applyHighlighting();
      });
      tabsEl.appendChild(btn);
    });

    // Build SVG canvas
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "24 44 1156 620");
    svg.setAttribute("class", "topology-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Interactive connected architecture topology of dashaun.cloud environments");

    // Arrowhead markers
    const defs = document.createElementNS(SVG_NS, "defs");
    const markerTypes = [
      ["ingress", "var(--c-cf)"],
      ["ai", "var(--c-ai)"],
      ["telemetry", "var(--c-obs)"],
      ["quality", "var(--c-mesh)"],
      ["planned", "var(--c-construction)"]
    ];
    markerTypes.forEach(([id, color]) => {
      const marker = document.createElementNS(SVG_NS, "marker");
      marker.setAttribute("id", `arrow-${id}`);
      marker.setAttribute("viewBox", "0 0 10 10");
      marker.setAttribute("refX", "8");
      marker.setAttribute("refY", "5");
      marker.setAttribute("markerWidth", "6");
      marker.setAttribute("markerHeight", "6");
      marker.setAttribute("orient", "auto-start-reverse");
      const arrow = document.createElementNS(SVG_NS, "path");
      arrow.setAttribute("d", "M 0 1.5 L 8.5 5 L 0 8.5 z");
      arrow.setAttribute("fill", color);
      marker.appendChild(arrow);
      defs.appendChild(marker);
    });
    svg.appendChild(defs);

    const containersLayer = document.createElementNS(SVG_NS, "g");
    const linksLayer = document.createElementNS(SVG_NS, "g");
    const nodesLayer = document.createElementNS(SVG_NS, "g");
    svg.append(containersLayer, linksLayer, nodesLayer);

    // Draw zone/container frames first
    const containerNodes = data.nodes.filter((n) => n.isContainer);
    const leafNodes = data.nodes.filter((n) => !n.isContainer);

    const nodeEls = new Map();
    const linkEls = new Map();

    containerNodes.forEach((node) => {
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("class", "topo-node");
      g.setAttribute("data-id", node.id);
      g.setAttribute("data-category", node.category);
      g.setAttribute("tabindex", "0");
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", `${node.label}: click for architectural details`);

      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", node.x);
      rect.setAttribute("y", node.y);
      rect.setAttribute("width", node.w);
      rect.setAttribute("height", node.h);
      rect.setAttribute("rx", "14");
      rect.setAttribute("class", "topo-zone-box");
      rect.setAttribute("data-category", node.category);

      const title = document.createElementNS(SVG_NS, "text");
      title.setAttribute("x", node.x + 16);
      title.setAttribute("y", node.y + 24);
      title.setAttribute("class", "topo-container-label");
      title.textContent = node.label;

      const tag = document.createElementNS(SVG_NS, "text");
      tag.setAttribute("x", node.x + node.w - 14);
      tag.setAttribute("y", node.y + 23);
      tag.setAttribute("text-anchor", "end");
      tag.setAttribute("class", "topo-container-tag");
      tag.textContent = node.status === "live" ? "LIVE" : "UNDER CONSTRUCTION";

      g.append(rect, title, tag);
      bindNodeEvents(g, node.id);
      containersLayer.appendChild(g);
      nodeEls.set(node.id, g);
    });

    // Draw animated connection links
    data.links.forEach((link, index) => {
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("class", "topo-link-group");
      g.setAttribute("data-id", link.id);
      g.setAttribute("data-from", link.from);
      g.setAttribute("data-to", link.to);

      const base = document.createElementNS(SVG_NS, "path");
      base.setAttribute("id", `path-${link.id}`);
      base.setAttribute("d", link.path);
      base.setAttribute("class", "topo-link-base");
      base.setAttribute("data-type", link.type);
      base.setAttribute("marker-end", `url(#arrow-${link.type})`);

      const flow = document.createElementNS(SVG_NS, "path");
      flow.setAttribute("d", link.path);
      flow.setAttribute("class", "topo-link-flow");
      flow.setAttribute("data-type", link.type);

      // Animated data packet traveling along path
      const packet = document.createElementNS(SVG_NS, "circle");
      packet.setAttribute("r", link.dashed ? "3.2" : "4");
      packet.setAttribute("class", "topo-packet");
      packet.setAttribute("data-type", link.type);

      const anim = document.createElementNS(SVG_NS, "animateMotion");
      anim.setAttribute("dur", link.dashed ? "4.6s" : `${2.4 + (index % 4) * 0.45}s`);
      anim.setAttribute("repeatCount", "indefinite");
      anim.setAttribute("begin", `${(index % 5) * 0.35}s`);

      const mpath = document.createElementNS(SVG_NS, "mpath");
      mpath.setAttribute("href", `#path-${link.id}`);
      anim.appendChild(mpath);
      packet.appendChild(anim);

      const title = document.createElementNS(SVG_NS, "title");
      title.textContent = link.label;

      g.append(title, base, flow, packet);
      linksLayer.appendChild(g);
      linkEls.set(link.id, { el: g, link, packet });
    });

    // Draw interactive leaf nodes
    leafNodes.forEach((node) => {
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("class", "topo-node");
      g.setAttribute("data-id", node.id);
      g.setAttribute("data-category", node.category);
      g.setAttribute("tabindex", "0");
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", `${node.label}: click to inspect details`);

      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", node.x);
      rect.setAttribute("y", node.y);
      rect.setAttribute("width", node.w);
      rect.setAttribute("height", node.h);
      rect.setAttribute("class", "topo-node-rect");

      // Status indicator dot
      const dot = document.createElementNS(SVG_NS, "circle");
      dot.setAttribute("cx", node.x + node.w - 15);
      dot.setAttribute("cy", node.y + 18);
      dot.setAttribute("r", "4.2");
      dot.setAttribute("class", "topo-status-dot");
      dot.setAttribute("fill", node.status === "live" ? "var(--c-cf)" : "var(--c-construction)");

      const title = document.createElementNS(SVG_NS, "text");
      title.setAttribute("x", node.x + 14);
      title.setAttribute("y", node.y + 28);
      title.setAttribute("class", "topo-node-title");
      title.textContent = node.shortLabel || node.label;

      const sub1 = document.createElementNS(SVG_NS, "text");
      sub1.setAttribute("x", node.x + 14);
      sub1.setAttribute("y", node.y + 48);
      sub1.setAttribute("class", "topo-node-sub");
      const firstEndpoint = (node.endpoints && node.endpoints[0]) || "";
      sub1.textContent = truncate(firstEndpoint, Math.floor(node.w / 7.2));

      g.append(rect, dot, title, sub1);

      if (node.h >= 94) {
        const sub2 = document.createElementNS(SVG_NS, "text");
        sub2.setAttribute("x", node.x + 14);
        sub2.setAttribute("y", node.y + 68);
        sub2.setAttribute("class", "topo-node-sub");
        sub2.textContent = truncate(node.boundary || "", Math.floor(node.w / 7.2));
        g.appendChild(sub2);
      }

      if (node.status === "construction") {
        const badgeText = document.createElementNS(SVG_NS, "text");
        badgeText.setAttribute("x", node.x + 14);
        badgeText.setAttribute("y", node.y + node.h - 14);
        badgeText.setAttribute("class", "topo-node-sub");
        badgeText.setAttribute("fill", "var(--c-construction)");
        badgeText.textContent = "UNDER CONSTRUCTION";
        g.appendChild(badgeText);
      }

      bindNodeEvents(g, node.id);
      nodesLayer.appendChild(g);
      nodeEls.set(node.id, g);
    });

    canvasEl.innerHTML = "";
    canvasEl.appendChild(svg);

    function bindNodeEvents(el, id) {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        selectNode(id);
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectNode(id);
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
    }

    function updateCaption() {
      const flow = data.flows.find((f) => f.id === activeFlow);
      if (captionEl && flow) {
        captionEl.textContent = flow.description;
      }
    }

    function getConnectedNodeIds(nodeId) {
      const set = new Set([nodeId]);
      data.links.forEach((l) => {
        if (l.from === nodeId || l.to === nodeId) {
          set.add(l.from);
          set.add(l.to);
        }
      });
      return set;
    }

    function applyHighlighting() {
      const focusId = hoveredId;
      const activeLinks = new Set();
      const activeNodes = new Set();

      data.links.forEach((l) => {
        const inFlow = activeFlow === "all" || l.flows.includes(activeFlow);
        const touchesFocus = !focusId || l.from === focusId || l.to === focusId;
        if (inFlow && touchesFocus) {
          activeLinks.add(l.id);
          activeNodes.add(l.from);
          activeNodes.add(l.to);
        }
      });

      if (focusId) {
        getConnectedNodeIds(focusId).forEach((id) => activeNodes.add(id));
      }

      linkEls.forEach(({ el, packet }, id) => {
        const on = activeLinks.has(id);
        el.classList.toggle("is-dimmed", !on);
        packet.style.display = on && !paused ? "" : "none";
      });

      nodeEls.forEach((el, id) => {
        const node = nodeMap.get(id);
        el.classList.toggle("is-selected", id === selectedId);
        if (activeFlow === "all" && !focusId) {
          el.classList.remove("is-dimmed");
        } else if (node.isContainer) {
          el.classList.toggle("is-dimmed", false);
        } else {
          el.classList.toggle("is-dimmed", !activeNodes.has(id));
        }
      });
    }

    function selectNode(id) {
      selectedId = id;
      renderInspector(id);
      applyHighlighting();
    }

    function renderInspector(id) {
      const node = nodeMap.get(id);
      if (!node || !inspectorEl) return;

      const statusBadge =
        node.status === "live"
          ? `<span class="badge badge-live">Live</span>`
          : `<span class="badge badge-construction">Under Construction</span>`;

      const incoming = data.links.filter((l) => l.to === id);
      const outgoing = data.links.filter((l) => l.from === id);

      const connButtons = [...incoming.map((l) => ({ dir: "In", peer: l.from, label: l.label })),
        ...outgoing.map((l) => ({ dir: "Out", peer: l.to, label: l.label }))]
        .map((c) => {
          const peerNode = nodeMap.get(c.peer);
          if (!peerNode) return "";
          return `<button type="button" class="conn-chip" data-jump="${peerNode.id}" title="${escapeHtml(c.label)}">
            <span>${c.dir}:</span> ${escapeHtml(peerNode.shortLabel || peerNode.label)}
          </button>`;
        })
        .join("");

      const endpointsHtml = (node.endpoints || [])
        .map((ep) => `<li>${escapeHtml(ep)}</li>`)
        .join("");

      const detailsHtml = (node.details || [])
        .map((d) => `<li>${escapeHtml(d)}</li>`)
        .join("");

      inspectorEl.innerHTML = `
        <div class="inspector-header">
          <div class="inspector-title-row">
            <h3>${escapeHtml(node.label)}</h3>
            ${statusBadge}
          </div>
          <div class="inspector-boundary">${escapeHtml(node.boundary)}</div>
          <p style="margin:0;font-size:0.94rem;">${escapeHtml(node.summary)}</p>
        </div>

        <div class="inspector-section">
          <h4>Endpoints &amp; Scope</h4>
          <ul class="endpoint-list">${endpointsHtml}</ul>
        </div>

        <div class="inspector-section">
          <h4>Architecture Details</h4>
          <ul class="detail-bullets">${detailsHtml}</ul>
        </div>

        ${
          connButtons
            ? `<div class="inspector-section">
                <h4>Connected Hops (Click to Follow)</h4>
                <div class="connection-chips">${connButtons}</div>
              </div>`
            : ""
        }

        <div class="inspector-footer">
          <span class="mono" style="font-size:0.76rem;color:var(--ink-subtle);">Updated ${escapeHtml(data.updated)}</span>
          ${
            node.deepLink
              ? `<a class="btn btn-primary btn-sm" href="${node.deepLink}">Drill Down &rarr;</a>`
              : ""
          }
        </div>
      `;

      inspectorEl.querySelectorAll("[data-jump]").forEach((btn) => {
        btn.addEventListener("click", () => selectNode(btn.getAttribute("data-jump")));
      });
    }

    // Pause / Resume animation
    if (pauseBtn) {
      const syncPauseLabel = () => {
        pauseBtn.textContent = paused ? "Resume Flow" : "Pause Flow";
        pauseBtn.setAttribute("aria-pressed", String(paused));
        studio.setAttribute("data-paused", String(paused));
        applyHighlighting();
      };
      syncPauseLabel();
      pauseBtn.addEventListener("click", () => {
        paused = !paused;
        syncPauseLabel();
      });
    }

    // Presentation mode (P shortcut + Escape)
    function setPresenting(on) {
      studio.setAttribute("data-presenting", String(on));
      document.body.style.overflow = on ? "hidden" : "";
      if (presentBtn) {
        presentBtn.textContent = on ? "Exit Presentation" : "Present";
      }
    }

    if (presentBtn) {
      presentBtn.addEventListener("click", () => {
        const on = studio.getAttribute("data-presenting") === "true";
        setPresenting(!on);
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.key === "Escape" && studio.getAttribute("data-presenting") === "true") {
        setPresenting(false);
      } else if ((e.key === "p" || e.key === "P") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const on = studio.getAttribute("data-presenting") === "true";
        setPresenting(!on);
      }
    });

    updateCaption();
    selectNode(selectedId);
  }

  /* ------------------------------------------------------------------------
     Automation Environment Interactive Cutaway
     ------------------------------------------------------------------------ */
  async function initCutaway() {
    const container = document.querySelector("[data-automation-cutaway]");
    if (!container) return;

    const res = await fetch("/data/topology.json");
    if (!res.ok) return;
    const data = await res.json();
    const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
    const detailPanel = container.querySelector("[data-cutaway-inspector]");
    const buttons = container.querySelectorAll("[data-cutaway-node]");

    function renderCutawayDetail(id) {
      const node = nodeMap.get(id);
      if (!node || !detailPanel) return;

      buttons.forEach((b) =>
        b.setAttribute("aria-pressed", String(b.getAttribute("data-cutaway-node") === id))
      );

      detailPanel.innerHTML = `
        <div class="inspector-header">
          <div class="inspector-title-row">
            <h3>${escapeHtml(node.label)}</h3>
            <span class="badge badge-live">Live</span>
          </div>
          <div class="inspector-boundary">${escapeHtml(node.boundary)}</div>
          <p style="margin:0;font-size:0.94rem;">${escapeHtml(node.summary)}</p>
        </div>
        <div class="inspector-section">
          <h4>Endpoints &amp; Scope</h4>
          <ul class="endpoint-list">
            ${(node.endpoints || []).map((e) => `<li>${escapeHtml(e)}</li>`).join("")}
          </ul>
        </div>
        <div class="inspector-section">
          <h4>How It Works</h4>
          <ul class="detail-bullets">
            ${(node.details || []).map((d) => `<li>${escapeHtml(d)}</li>`).join("")}
          </ul>
        </div>
      `;
    }

    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        renderCutawayDetail(btn.getAttribute("data-cutaway-node"));
      });
    });

    renderCutawayDetail("physical-host");
  }

  /* ------------------------------------------------------------------------
     AI Infrastructure: Accelerators + Filterable Live Model Catalog
     ------------------------------------------------------------------------ */
  async function initModelCatalog() {
    const root = document.querySelector("[data-models-root]");
    if (!root) return;

    const res = await fetch("/data/models.json");
    if (!res.ok) return;
    const data = await res.json();

    const accelEl = root.querySelector("[data-accelerators]");
    const filtersEl = root.querySelector("[data-model-filters]");
    const searchEl = root.querySelector("[data-model-search]");
    const tbodyEl = root.querySelector("[data-model-tbody]");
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

    if (!tbodyEl) return;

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
          filtersEl.querySelectorAll(".flow-tab").forEach((b) =>
            b.setAttribute("aria-pressed", String(b === btn))
          );
          renderRows();
        });
        filtersEl.appendChild(btn);
      });
    }

    if (searchEl) {
      searchEl.addEventListener("input", (e) => {
        query = e.target.value.trim().toLowerCase();
        renderRows();
      });
    }

    function renderRows() {
      const filtered = data.models.filter((m) => {
        const matchCap = activeCap === "all" || m.capabilities.includes(activeCap);
        const hay = `${m.id} ${m.displayName} ${m.provider} ${m.acceleratorType} ${m.role}`.toLowerCase();
        const matchQ = !query || hay.includes(query);
        return matchCap && matchQ;
      });

      if (countEl) {
        countEl.textContent = `${filtered.length} of ${data.models.length} models`;
      }

      if (!filtered.length) {
        tbodyEl.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:2rem;color:var(--ink-muted);">No models match that filter.</td></tr>`;
        return;
      }

      tbodyEl.innerHTML = filtered
        .map(
          (m) => `
          <tr>
            <td>
              <div class="model-id-cell">
                <strong>${escapeHtml(m.displayName)}</strong>
              </div>
              <div class="model-id-cell" style="margin-top:0.25rem;">
                <code>${escapeHtml(m.id)}</code>
                <button type="button" class="copy-btn" data-copy="${escapeHtml(m.id)}">Copy</button>
              </div>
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

      tbodyEl.querySelectorAll("[data-copy]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const val = btn.getAttribute("data-copy");
          try {
            await navigator.clipboard.writeText(val);
            btn.textContent = "Copied";
            setTimeout(() => (btn.textContent = "Copy"), 1400);
          } catch {
            btn.textContent = "Manual";
          }
        });
      });
    }

    renderRows();
  }

  /* ------------------------------------------------------------------------
     Roadmap Renderer
     ------------------------------------------------------------------------ */
  async function initRoadmap() {
    const root = document.querySelector("[data-roadmap-root]");
    if (!root) return;

    const res = await fetch("/data/roadmap.json");
    if (!res.ok) return;
    const data = await res.json();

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
     ------------------------------------------------------------------------ */
  async function initGallery() {
    const root = document.querySelector("[data-gallery-root]");
    if (!root) return;

    const res = await fetch("/data/gallery.json");
    if (!res.ok) return;
    const data = await res.json();
    const limit = Number(root.getAttribute("data-gallery-limit") || 0);
    const items = limit > 0 ? data.items.slice(0, limit) : data.items;

    const dialog = document.querySelector("[data-lightbox]");
    const dialogImg = dialog ? dialog.querySelector("img") : null;
    const dialogTitle = dialog ? dialog.querySelector("[data-lightbox-title]") : null;
    const dialogClose = dialog ? dialog.querySelector("[data-lightbox-close]") : null;

    if (dialogClose && dialog) {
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
                  ? `<img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.alt)}" loading="lazy" data-zoom-src="${escapeHtml(item.src)}" data-zoom-title="${escapeHtml(item.title)}">`
                  : `<div class="gallery-placeholder">
                      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
                        <rect x="3" y="5" width="18" height="14" rx="2"/>
                        <circle cx="9" cy="10" r="1.5"/>
                        <path d="M21 15l-5-5-6 6-2-2-5 5"/>
                      </svg>
                      <strong>Hardware Photo Slot Ready</strong>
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

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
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
