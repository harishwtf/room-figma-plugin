// Motion Prep Pro — v2.4 — © Harish D

// ---------- HELPER FUNCTIONS ----------

function postDone(summary) {
  figma.ui.postMessage({ type: "done", summary });
  figma.notify(summary);
}

// Check if a layer has visual properties worth keeping
function hasVisualStyle(node) {
  if (node.type === "BOOLEAN_OPERATION") return true; 
  const hasFills = "fills" in node && Array.isArray(node.fills) && node.fills.some(f => f.type !== "NONE" && f.visible !== false);
  const hasStrokes = "strokes" in node && Array.isArray(node.strokes) && node.strokes.some(s => s.type !== "NONE" && s.visible !== false);
  const hasEffects = "effects" in node && Array.isArray(node.effects) && node.effects.some(e => e.visible !== false);
  const clips = "clipsContent" in node && node.clipsContent === true;
  return !!(hasFills || hasStrokes || hasEffects || clips);
}

// Matrix math to keep layers from "jumping" during reparenting
function mult(m1, m2) {
  const [a1, b1, tx1] = m1[0]; const [c1, d1, ty1] = m1[1];
  const [a2, b2, tx2] = m2[0]; const [c2, d2, ty2] = m2[1];
  return [[a1*a2+b1*c2, a1*b2+b1*d2, a1*tx2+b1*ty2+tx1], [c1*a2+d1*c2, c1*b2+d1*d2, c1*tx2+d1*ty2+ty1]];
}
function inv(m) {
  const [a, b, tx] = m[0]; const [c, d, ty] = m[1];
  const det = a * d - b * c || 1e-8;
  const ia = d/det, ib = -b/det, ic = -c/det, id = a/det;
  return [[ia, ib, -(ia*tx+ib*ty)], [ic, id, -(ic*tx+id*ty)]];
}

function reparentPreserveAbs(child, newParent, insertIndex) {
  if (child.removed || newParent.removed) return;
  const abs = child.absoluteTransform;
  if ("layoutMode" in newParent && newParent.layoutMode !== "NONE" && "layoutPositioning" in child) {
    child.layoutPositioning = "ABSOLUTE";
  }
  if (typeof insertIndex === 'number') newParent.insertChild(insertIndex, child);
  else newParent.appendChild(child);
  child.relativeTransform = mult(inv(newParent.absoluteTransform), abs);
}

// Helper to keep UI alive during heavy tasks
async function sync() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

// ---------- CORE ACTIONS ----------

async function detachInstancesIn(nodes) {
  let count = 0;
  const instances = [];
  for (const node of nodes) {
    if (node.type === "INSTANCE") instances.push(node);
    if ("findAll" in node) instances.push(...node.findAll(n => n.type === "INSTANCE"));
  }
  for (let i = instances.length - 1; i >= 0; i--) {
    const inst = instances[i];
    try { if (!inst.removed) { inst.detachInstance(); count++; } } catch (e) { }
    if (i % 20 === 0) await sync(); // Keep UI alive
  }
  return count;
}

async function removeHiddenLayersIn(nodes, removeZeroOpacity = false) {
  let removed = 0;
  for (const root of nodes) {
    if (root.removed) continue;
    const targets = ("findAll" in root) ? root.findAll(n => {
      const isHidden = !n.visible;
      const isZeroOpacity = removeZeroOpacity && "opacity" in n && n.opacity === 0;
      return isHidden || isZeroOpacity;
    }) : [];
    for (let i = targets.length - 1; i >= 0; i--) {
      const node = targets[i];
      if (!node.locked && !node.removed) { 
        try { node.remove(); removed++; } catch(e) {}
      }
      if (i % 50 === 0) await sync();
    }
  }
  return removed;
}

async function removeAutoLayoutIn(nodes) {
  let count = 0;
  for (const root of nodes) {
    if (root.removed) continue;
    const layouts = [];
    if ("layoutMode" in root && root.layoutMode !== "NONE") layouts.push(root);
    if ("findAll" in root) layouts.push(...root.findAll(n => "layoutMode" in n && n.layoutMode !== "NONE"));
    for (const node of layouts) { node.layoutMode = "NONE"; count++; }
    await sync();
  }
  return count;
}

async function ungroupWrappersIn(nodes) {
  let count = 0;
  let allNodes = [];

  // 1. Gather all potential wrappers
  for (const root of nodes) {
    if (root.removed) continue;
    if (root.type === "GROUP" || root.type === "FRAME") allNodes.push(root);
    if ("findAll" in root) allNodes.push(...root.findAll(n => n.type === "GROUP" || n.type === "FRAME"));
  }

  // 2. Sort by depth (Top-Down). Shallow nodes first (fewer parents)
  // This is the key fix for "Clean Wrappers"
  const getDepth = (node) => {
    let depth = 0;
    let parent = node.parent;
    while (parent) { depth++; parent = parent.parent; }
    return depth;
  };

  const sorted = allNodes.map(n => ({node: n, depth: getDepth(n)}))
                         .sort((a, b) => a.depth - b.depth);

  // 3. Process
  for (let i = 0; i < sorted.length; i++) {
    const node = sorted[i].node;
    if (!node.removed && node.parent && !hasVisualStyle(node)) {
      const parent = node.parent;
      const children = [...node.children];
      const index = parent.children.indexOf(node);

      for (const child of children) {
        reparentPreserveAbs(child, parent, index);
      }
      try { node.remove(); count++; } catch(e) {}
    }
    if (i % 30 === 0) await sync(); // Breath for the UI
  }
  return count;
}

async function smartRename(nodes) {
  let count = 0;
  const targets = ["Vector", "Union", "Boolean", "Subtract", "Intersect", "Exclude", "Star", "Ellipse", "Rectangle", "Frame", "Group"];
  for (const root of nodes) {
    const subNodes = ("findAll" in root) ? root.findAll(() => true) : [root];
    for (let i = 0; i < subNodes.length; i++) {
      const s = subNodes[i];
      if (s.removed) continue;
      const isGeneric = targets.some(t => new RegExp(`^${t}\\s*\\d*$`, 'i').test(s.name));
      if (isGeneric) { s.name = s.type.toLowerCase(); count++; }
      else {
        const newName = s.name.replace(/\s+copy(\s+\d+)?$/i, "").replace(/\.svg$/i, "");
        if (newName !== s.name) { s.name = newName; count++; }
      }
      if (i % 100 === 0) await sync();
    }
  }
  return count;
}

// ---------- UI HANDLER ----------

figma.showUI(__html__, { width: 320, height: 550, themeColors: true });

figma.ui.onmessage = async (msg) => {
  const sel = figma.currentPage.selection;
  if (sel.length === 0) { figma.notify("Select layers first"); return; }

  switch (msg.type) {
    case "clean": {
      let det = 0, hid = 0, lay = 0, ung = 0;

      if (msg.detach) det = await detachInstancesIn(sel);
      if (msg.hidden) hid = await removeHiddenLayersIn(sel, msg.opacity);
      if (msg.al) lay = await removeAutoLayoutIn(sel);
      if (msg.ungroup) ung = await ungroupWrappersIn(sel);

      let res = [];
      if (det) res.push(`Detached ${det}`);
      if (hid) res.push(`Deleted ${hid}`);
      if (lay) res.push(`Fixed ${lay} AL`);
      if (ung) res.push(`Ungrouped ${ung}`);
      postDone(res.length ? res.join(" • ") : "Cleaned!");
      break;
    }

    case "flattenOne": {
      try { const f = figma.flatten(sel); figma.currentPage.selection = [f]; postDone("Flattened One"); } 
      catch (e) { postDone("Error"); }
      break;
    }

    case "flattenInd": {
      let c = 0;
      for (const n of sel) { try { figma.flatten([n]); c++; } catch (e) {} }
      postDone(`Flattened ${c} items`);
      break;
    }

    case "rasterize": {
      let c = 0;
      for (const n of sel) {
        try {
          const r = await n.rasterize();
          r.x = n.x; r.y = n.y; r.name = n.name + "_raster";
          n.remove(); c++;
        } catch (e) { }
      }
      postDone(`Rasterized ${c} layers`);
      break;
    }

    case "unmask": {
      let c = 0;
      for (const root of sel) {
        const masks = ("findAll" in root) ? root.findAll(n => "isMask" in n && n.isMask === true) : [];
        for (const m of masks) { m.isMask = false; c++; }
      }
      postDone(`Released ${c} masks`);
      break;
    }

    case "rename": {
      const c = await smartRename(sel);
      postDone(`Renamed ${c} layers`);
      break;
    }
  }
};