// Room by Harish — © Harish D

figma.showUI(__html__, { width: 320, height: 620, themeColors: true });

// ---------- HELPERS ----------

function postDone(summary) {
  figma.ui.postMessage({ type: "done", summary });
}

// Yield to the event loop so the Figma UI stays responsive during heavy loops.
function sync() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function isNodeValid(node) {
  try { return node && !node.removed; } catch (e) { return false; }
}

function hasVisualStyle(node) {
  if (!isNodeValid(node)) return true;
  const hasFills = "fills" in node && Array.isArray(node.fills) && node.fills.some(f => f.type !== "NONE" && f.visible !== false);
  const hasStrokes = "strokes" in node && Array.isArray(node.strokes) && node.strokes.some(s => s.type !== "NONE" && s.visible !== false);
  const hasEffects = "effects" in node && Array.isArray(node.effects) && node.effects.some(e => e.visible !== false);
  const isMask = "isMask" in node && node.isMask === true;
  const clipsContent = "clipsContent" in node && node.clipsContent === true;
  if (node.type === "GROUP") return false;
  return !!(hasFills || hasStrokes || hasEffects || isMask || clipsContent);
}

function mult(m1, m2) {
  const [a1, b1, tx1] = m1[0]; const [c1, d1, ty1] = m1[1];
  const [a2, b2, tx2] = m2[0]; const [c2, d2, ty2] = m2[1];
  return [
    [a1 * a2 + b1 * c2, a1 * b2 + b1 * d2, a1 * tx2 + b1 * ty2 + tx1],
    [c1 * a2 + d1 * c2, c1 * b2 + d1 * d2, c1 * tx2 + d1 * ty2 + ty1]
  ];
}

function inv(m) {
  const [a, b, tx] = m[0]; const [c, d, ty] = m[1];
  const det = a * d - b * c || 1e-8;
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  const itx = -(ia * tx + ib * ty), ity = -(ic * tx + id * ty);
  return [[ia, ib, itx], [ic, id, ity]];
}

function reparentPreserveAbs(child, newParent, insertIndex) {
  if (!isNodeValid(child) || !isNodeValid(newParent)) return;
  const abs = child.absoluteTransform;
  try {
    if (typeof insertIndex === 'number') { newParent.insertChild(insertIndex, child); }
    else { newParent.appendChild(child); }
    let targetTransform = (newParent.type === "GROUP") ? (newParent.parent ? newParent.parent.absoluteTransform : [[1,0,0],[0,1,0]]) : newParent.absoluteTransform;
    child.relativeTransform = mult(inv(targetTransform), abs);
    // Only force absolute positioning when dropping into an auto-layout parent,
    // otherwise we leave stray layoutPositioning flags on plain frames/groups.
    if ("layoutPositioning" in child && "layoutMode" in newParent && newParent.layoutMode !== "NONE") {
      child.layoutPositioning = "ABSOLUTE";
    }
  } catch (e) { console.warn(e); }
}

// ---------- ACTIONS ----------

async function detachInstancesIn(nodes) {
  let count = 0;
  const instances = [];
  for (const node of nodes) {
    if (!isNodeValid(node)) continue;
    if (node.type === "INSTANCE") instances.push(node);
    if ("findAll" in node) instances.push(...node.findAll(n => n.type === "INSTANCE"));
  }
  const reversed = instances.reverse();
  for (let i = 0; i < reversed.length; i++) {
    const inst = reversed[i];
    if (isNodeValid(inst)) { try { inst.detachInstance(); count++; } catch (e) { } }
    if (i % 20 === 0) await sync();
  }
  return count;
}

async function removeAutoLayoutIn(nodes) {
  let count = 0;
  for (const root of nodes) {
    if (!isNodeValid(root)) continue;
    const layouts = [];
    if ("layoutMode" in root && root.layoutMode !== "NONE") layouts.push(root);
    if ("findAll" in root) layouts.push(...root.findAll(n => "layoutMode" in n && n.layoutMode !== "NONE"));
    for (const node of layouts) {
      if (isNodeValid(node)) { node.layoutMode = "NONE"; count++; }
    }
    await sync();
  }
  return count;
}

async function ungroupWrappers(nodes) {
  let count = 0;
  const allNodes = [];
  for (const n of nodes) {
    if (isNodeValid(n) && "findAll" in n) allNodes.push(...n.findAll(c => (c.type === "FRAME" || c.type === "GROUP")));
  }
  const reversed = allNodes.reverse();
  for (let i = 0; i < reversed.length; i++) {
    const node = reversed[i];
    if (isNodeValid(node) && !hasVisualStyle(node)) {
      const parent = node.parent;
      if (parent && "children" in parent) {
        const idx = parent.children.indexOf(node);
        const childrenToMove = [...node.children];
        for (let j = childrenToMove.length - 1; j >= 0; j--) {
          if (isNodeValid(childrenToMove[j])) reparentPreserveAbs(childrenToMove[j], parent, idx);
        }
        if (isNodeValid(node) && node.children.length === 0) { try { node.remove(); count++; } catch (e) {} }
      }
    }
    if (i % 30 === 0) await sync();
  }
  return count;
}

async function removeGhostsIn(nodes) {
  let removed = 0;
  for (const root of nodes) {
    if (!isNodeValid(root)) continue;
    const ghosts = ("findAll" in root) ? root.findAll(n => !n.visible || n.opacity === 0 || (n.width === 0 && n.height === 0)) : [];
    const reversed = ghosts.reverse();
    for (let i = 0; i < reversed.length; i++) {
      const node = reversed[i];
      if (isNodeValid(node) && !node.locked) { try { node.remove(); removed++; } catch(e) {} }
      if (i % 50 === 0) await sync();
    }
  }
  return removed;
}

async function outlineTextIn(nodes) {
  let count = 0, processed = 0;
  for (const root of nodes) {
    if (!isNodeValid(root)) continue;
    const textNodes = ("findAll" in root) ? root.findAll(n => n.type === "TEXT") : (root.type === "TEXT" ? [root] : []);
    for (const t of textNodes) {
      if (!isNodeValid(t) || t.characters.length === 0) continue;
      try {
        // fontName is figma.mixed when a node mixes fonts/weights — load every
        // font in the range, not just t.fontName, or outlineText() throws.
        const fonts = t.getRangeAllFontNames(0, t.characters.length);
        for (const f of fonts) await figma.loadFontAsync(f);
        figma.outlineText(t);
        count++;
      } catch (e) { console.warn(e); }
      if (++processed % 10 === 0) await sync();
    }
  }
  return count;
}

async function rasterizeIn(nodes) {
  // The Figma API has no figma.rasterize()/node.rasterize(). Rasterizing means
  // exporting the node to a PNG and swapping it for a rectangle with an image fill.
  let count = 0;
  for (const n of nodes) {
    if (!isNodeValid(n)) continue;
    try {
      const bytes = await n.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: 2 } });
      const image = figma.createImage(bytes);
      const rect = figma.createRectangle();
      rect.resize(Math.max(n.width, 0.01), Math.max(n.height, 0.01));
      rect.x = n.x;
      rect.y = n.y;
      rect.name = n.name + "_raster";
      rect.fills = [{ type: "IMAGE", scaleMode: "FILL", imageHash: image.hash }];
      const parent = n.parent;
      if (parent && "children" in parent) {
        parent.insertChild(parent.children.indexOf(n), rect);
      } else {
        figma.currentPage.appendChild(rect);
      }
      n.remove();
      count++;
    } catch (e) { console.warn(e); }
    if (count % 10 === 0) await sync();
  }
  return count;
}

async function smartRename(nodes) {
  let count = 0, processed = 0;
  const targets = ["Vector", "Union", "Boolean", "Subtract", "Intersect", "Exclude", "Star", "Ellipse", "Rectangle", "Frame", "Group"];
  for (const root of nodes) {
    if (!isNodeValid(root)) continue;
    const subNodes = ("findAll" in root) ? root.findAll(() => true) : [root];
    for (const s of subNodes) {
      if (!isNodeValid(s)) continue;
      const isGeneric = targets.some(t => new RegExp(`^${t}\\s*\\d*$`, 'i').test(s.name));
      if (isGeneric) {
        s.name = s.type.toLowerCase();
        count++;
      } else {
        // Strip import noise: " copy", " copy 2", ".svg".
        const newName = s.name.replace(/\s+copy(\s+\d+)?$/i, "").replace(/\.svg$/i, "");
        if (newName && newName !== s.name) { s.name = newName; count++; }
      }
      if (++processed % 100 === 0) await sync();
    }
  }
  return count;
}

// ---------- MAIN HANDLER ----------

figma.ui.onmessage = async (msg) => {
  let sel = figma.currentPage.selection.filter(isNodeValid);
  if (sel.length === 0) { figma.notify("Select layers first"); postDone("No selection"); return; }

  try {
    if (msg.type === "clean") {
      if (msg.duplicate) {
        // Shift the whole duplicated set aside by one uniform offset so the
        // internal layout of a multi-node selection is preserved.
        const minX = Math.min(...sel.map(n => n.x));
        const maxX = Math.max(...sel.map(n => n.x + n.width));
        const dx = (maxX - minX) + 100;
        const clones = [];
        for (const n of sel) {
          const clone = n.clone();
          clone.x = n.x + dx;
          clones.push(clone);
        }
        figma.currentPage.selection = clones;
        sel = clones;
      }
      let det = 0, lay = 0, hid = 0, txt = 0, ung = 0;
      if (msg.detach) det = await detachInstancesIn(sel);
      if (msg.al) lay = await removeAutoLayoutIn(sel);
      if (msg.text) txt = await outlineTextIn(sel);
      if (msg.hidden) hid = await removeGhostsIn(sel);
      if (msg.ungroup) ung = await ungroupWrappers(sel);

      let res = [];
      if (det) res.push(`${det} Detached`);
      if (lay) res.push(`${lay} AL Fixed`);
      if (hid) res.push(`${hid} Ghosts Deleted`);
      if (txt) res.push(`${txt} Outlined`);
      if (ung) res.push(`${ung} Ungrouped`);
      postDone(res.length > 0 ? res.join(" • ") : "Shambles Complete!");
    }

    if (msg.type === "rename") postDone(`Renamed ${await smartRename(sel)} layers`);
    if (msg.type === "rasterize") postDone(`Rasterized ${await rasterizeIn(sel)} layers`);
    if (msg.type === "flattenOne") {
      try { const flat = figma.flatten(sel); figma.currentPage.selection = [flat]; postDone("Flattened into one"); } catch(e) { postDone("Failed"); }
    }
    if (msg.type === "flattenEach") {
      let c = 0;
      for (const n of sel) { if (isNodeValid(n)) { try { figma.flatten([n]); c++; } catch (e) {} } }
      postDone(`Flattened ${c} layers`);
    }
    if (msg.type === "unmask") {
      let c = 0;
      for (const root of sel) {
        const masks = ("findAll" in root) ? root.findAll(n => "isMask" in n && n.isMask === true) : [];
        if ("isMask" in root && root.isMask) { root.isMask = false; c++; }
        for (const m of masks) { if (isNodeValid(m)) { m.isMask = false; c++; } }
      }
      postDone(`Released ${c} masks`);
    }
  } catch (err) { postDone("Error: " + err.message); }
};
