// ============================================================================
// EXPORT
//
// Draws a static, print-ready copy of the map as it is right now (same view,
// same layers switched on, same basemap) and downloads it as a JPG, PNG or
// PDF. The layout copies the ArcGIS layouts: title across the top, legend
// inside the map, north arrow over the scale bar, and the logo.
//
// The image is drawn from the map's own data onto a large canvas, rather
// than taking a screenshot, so it stays sharp at print size. Settings are in
// EXPORT in js/config.js.
//
// CONTENTS
//   1. Page layout and drawing helpers
//   2. Basemap tiles
//   3. Map layers ............... polygons, lines, circles, symbols
//   4. Placement .............. where things are; neighborhood labels
//   5. Legend
//   6. Scale bar, north arrow, credit box
//   7. Building the image ....... exportMap(), and JPG / PNG / PDF files
//   8. Download options ......... addExportButton()
// ============================================================================

import { MAP, LAYERS, LAYER_LIST, PANES, RISK_SCALE, TOP_TRACTS, EXPORT } from "./config.js";


// ============================================================================
// 1. PAGE LAYOUT AND DRAWING HELPERS
// ============================================================================

const FONT = "Arial, Helvetica, sans-serif";

// Drawing order of Leaflet's own panes, alongside the map's (config.js)
const PANE_Z = { tilePane: 200, overlayPane: 400, markerPane: 600 };
PANES.forEach(pane => { PANE_Z[pane.name] = pane.zIndex; });

const layerConfig = id => LAYERS.find(config => config.id === id);

function setFont(ctx, size, bold = false) {
    ctx.font = (bold ? "bold " : "") + size + "px " + FONT;
}

const boxesOverlap = (a, b) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function loadImage(url) {
    return new Promise(resolve => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);    // a missing tile is left blank
        image.src = url;
    });
}

// Reads a style value that only exists in css/styles.css, by briefly adding
// an element with the given classes to the page.
function readCss(html, selector, properties) {

    const holder = document.createElement("div");
    holder.style.cssText = "position:absolute;left:-9999px;top:0";
    holder.innerHTML = html;
    document.body.appendChild(holder);

    const style = getComputedStyle(selector ? holder.querySelector(selector) : holder.firstChild);
    const values = properties.map(name => style.getPropertyValue(name).trim());

    holder.remove();
    return values;
}

// ---- Symbol shapes (the clip-path polygons in css/styles.css, section 6) ---

const shapeCache = {};

// Returns a function that adds the shape, centered and "size" wide, to the
// current path.
function shapePath(shape) {

    if (!shapeCache[shape]) {

        const [path] = readCss(
            '<span class="symbol protective-shape-' + shape + '"></span>', null, ["--shape-path"]);

        const points = path.startsWith("polygon")
            ? path.slice(path.indexOf("(") + 1, path.lastIndexOf(")"))
                .split(",")
                .map(pair => pair.trim().split(/\s+/).map(value => parseFloat(value) / 100))
            : null;

        shapeCache[shape] = (ctx, x, y, size) => {
            if (!points) {
                ctx.moveTo(x + size / 2, y);
                ctx.arc(x, y, size / 2, 0, Math.PI * 2);
                return;
            }
            points.forEach(([px, py], index) => {
                const method = index === 0 ? "moveTo" : "lineTo";
                ctx[method](x - size / 2 + px * size, y - size / 2 + py * size);
            });
            ctx.closePath();
        };
    }

    return shapeCache[shape];
}

// A dark copy of the shape with a smaller colored copy on top, like the map.
function drawSymbol(ctx, shape, color, x, y, size, scale) {

    const addShape = shapePath(shape);

    ctx.beginPath();
    addShape(ctx, x, y, size);
    ctx.fillStyle = "rgba(40, 40, 40, 0.85)";
    ctx.fill();

    ctx.beginPath();
    addShape(ctx, x, y, size - 3 * scale);
    ctx.fillStyle = color;
    ctx.fill();
}

// ---- Top 5 school markers ---------------------------------------------------

function rankStyle(markerClass) {
    const [color] = readCss(
        '<div class="top-school-marker ' + markerClass + '"><span class="rank-number">1</span></div>',
        ".rank-number", ["color"]);
    return color || "#000000";
}

function drawRank(ctx, x, y, size, number, numberColor, scale) {

    ctx.beginPath();
    ctx.arc(x, y, size / 2 - scale, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 2 * scale;
    ctx.strokeStyle = "#000000";
    ctx.stroke();

    setFont(ctx, Math.round(size * 0.62), true);
    ctx.fillStyle = numberColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(number), x, y + size * 0.03);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
}

// The rank shown on a Top 5 marker, read back from its icon.
const markerRank = marker =>
    Number((marker.options.icon.options.html.match(/>(\d+)</) || [])[1]);


// ============================================================================
// 2. BASEMAP TILES
// ============================================================================

async function drawTiles(ctx, tileLayer, view) {

    const options = tileLayer.options;
    const maxZoom = options.maxNativeZoom ?? options.maxZoom ?? 19;

    // Tiles a little larger than their natural size keep the basemap's
    // text readable; very large images use fewer, bigger tiles.
    let tileZoom = Math.max(0, Math.min(maxZoom, Math.round(view.zoom)));

    const tileRange = zoom => {
        const scale = Math.pow(2, view.zoom - zoom);
        const left = view.origin.x / scale, top = view.origin.y / scale;
        return {
            scale, left, top,
            x0: Math.floor(left / 256), x1: Math.floor((left + view.frame.w / scale) / 256),
            y0: Math.floor(top / 256), y1: Math.floor((top + view.frame.h / scale) / 256)
        };
    };

    let range = tileRange(tileZoom);
    while ((range.x1 - range.x0 + 1) * (range.y1 - range.y0 + 1) > 300 && tileZoom > 0) {
        range = tileRange(--tileZoom);
    }

    const subdomains = options.subdomains || "abc";
    const tiles = [];
    const count = Math.pow(2, tileZoom);

    for (let x = range.x0; x <= range.x1; x++) {
        for (let y = range.y0; y <= range.y1; y++) {

            if (y < 0 || y >= count) continue;

            const wrappedX = ((x % count) + count) % count;
            const url = L.Util.template(tileLayer._url, L.extend({
                s: subdomains[Math.abs(wrappedX + y) % subdomains.length],
                x: wrappedX, y, z: tileZoom, r: ""
            }, options));

            tiles.push(loadImage(url).then(image => ({ image, x, y })));
        }
    }

    const size = 256 * range.scale;

    ctx.globalAlpha = options.opacity ?? 1;
    (await Promise.all(tiles)).forEach(({ image, x, y }) => {
        if (image) {
            ctx.drawImage(image,
                view.frame.x + x * size - range.left * range.scale,
                view.frame.y + y * size - range.top * range.scale,
                size + 0.5, size + 0.5);
        }
    });
    ctx.globalAlpha = 1;
}


// ============================================================================
// 3. MAP LAYERS
// ============================================================================

// Adds a polygon's or line's rings to the current path, in image pixels.
function addRings(ctx, latlngs, view, close) {

    if (L.LineUtil.isFlat(latlngs)) {
        latlngs.forEach((latlng, index) => {
            const point = view.toPixel(latlng);
            ctx[index === 0 ? "moveTo" : "lineTo"](point.x, point.y);
        });
        if (close) ctx.closePath();
        return;
    }

    latlngs.forEach(part => addRings(ctx, part, view, close));
}

// Uses the Leaflet style of each shape, so the image matches the screen.
function strokeAndFill(ctx, options, scale, canFill, minimumWidth = 0) {

    if (canFill && options.fill !== false) {
        ctx.globalAlpha = options.fillOpacity ?? 0.2;
        ctx.fillStyle = options.fillColor || options.color;
        ctx.fill("evenodd");
    }

    if (options.stroke !== false && options.weight > 0) {
        ctx.globalAlpha = options.opacity ?? 1;
        ctx.strokeStyle = options.color;
        ctx.lineWidth = Math.max(options.weight * scale, minimumWidth);
        ctx.setLineDash(options.dashArray
            ? String(options.dashArray).split(/[ ,]+/).map(value => value * scale)
            : []);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    ctx.globalAlpha = 1;
}

function drawLayer(ctx, config, layer, view) {

    const { lineScale, markerScale, unit } = view;
    const numberColor = config.type === "rankedPoints" ? rankStyle(config.markerClass) : null;

    layer.eachLayer(shape => {

        // ---- Circles (schools) ---------------------------------------------
        if (shape instanceof L.CircleMarker) {
            const point = view.toPixel(shape.getLatLng());
            ctx.beginPath();
            ctx.arc(point.x, point.y, shape.getRadius() * markerScale, 0, Math.PI * 2);
            strokeAndFill(ctx, shape.options, markerScale, true);
            return;
        }

        // ---- Polygons and lines --------------------------------------------
        if (shape instanceof L.Polyline) {
            ctx.beginPath();
            const isPolygon = shape instanceof L.Polygon;
            addRings(ctx, shape.getLatLngs(), view, isPolygon);
            ctx.lineJoin = "round";
            strokeAndFill(ctx, shape.options, lineScale, isPolygon, 0.8 * unit);
            return;
        }

        // ---- Markers: Top 5 schools and symbols ----------------------------
        if (shape instanceof L.Marker) {
            const point = view.toPixel(shape.getLatLng());
            if (config.type === "rankedPoints") {
                drawRank(ctx, point.x, point.y, 23 * markerScale, markerRank(shape), numberColor, markerScale);
            } else if (config.type === "symbolPoints") {
                drawSymbol(ctx, config.shape, config.color, point.x, point.y, 16 * markerScale, markerScale);
            }
        }
    });
}


// ============================================================================
// 4. WHERE THINGS ARE, AND NEIGHBORHOOD LABELS
//
// Everything on the map is first measured in image pixels: the shapes and
// the markers. The legend, scale bar and labels then look for room around
// them.
//
// Each neighborhood name looks for a spot that is completely inside its
// neighborhood and covers no marker, no other name and no part of the
// layout (legend, scale bar, logo), as close to the neighborhood's middle as
// possible. It shrinks, or breaks onto more lines, only when it has to. The
// tightest neighborhoods are placed first, while there is most room.
// ============================================================================

// All the pieces of a polygon in image pixels: [[outer ring, holes...], ...]
function projectedParts(shape, view) {
    const latlngs = shape.getLatLngs();
    const parts = L.LineUtil.isFlat(latlngs[0]) ? [latlngs] : latlngs;
    return parts.map(part => part.map(ring => ring.map(view.toPixel)));
}

function ringBox(ring) {
    const xs = ring.map(p => p.x), ys = ring.map(p => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function ringArea(ring) {
    return Math.abs(ring.reduce((sum, point, index) => {
        const next = ring[(index + 1) % ring.length];
        return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2);
}

function largestPart(shape, view) {
    return projectedParts(shape, view)
        .map(rings => ({ rings, area: ringArea(rings[0]) }))
        .sort((a, b) => b.area - a.area)[0];
}

function inside(point, rings) {

    let isInside = false;

    rings.forEach(ring => {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i], b = ring[j];
            if ((a.y > point.y) !== (b.y > point.y) &&
                point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) {
                isInside = !isInside;
            }
        }
    });

    return isInside;
}

// Is the whole box inside the polygon? Tests its corners, edge middles and
// a few points along its long edges.
function boxInside(box, rings) {
    for (const fx of [0, 0.25, 0.5, 0.75, 1]) {
        for (const fy of [0, 0.5, 1]) {
            if (!inside({ x: box.x + box.w * fx, y: box.y + box.h * fy }, rings)) return false;
        }
    }
    return true;
}

// Size of a marker on the page, as a box (half of its width each way).
function markerRadius(config, shape, view) {
    if (shape instanceof L.CircleMarker) return shape.getRadius() * view.markerScale;
    if (config.type === "rankedPoints") return 23 * view.markerScale / 2;
    return 8 * view.markerScale;
}

// The visible shapes and markers, in image pixels.
function buildDataIndex(map, layers, view) {

    const polygons = [];
    const points = [];

    LAYERS.filter(config => map.hasLayer(layers[config.id])).forEach(config => {
        layers[config.id].eachLayer(shape => {
            if (shape instanceof L.Polygon) {
                projectedParts(shape, view).forEach(rings =>
                    polygons.push({ rings, box: ringBox(rings[0]) }));
            } else if (shape.getLatLng) {
                const p = view.toPixel(shape.getLatLng());
                const r = markerRadius(config, shape, view);
                points.push({ x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r });
            }
        });
    });

    return { polygons, points };
}

// How much of the map's data a box would cover (lower is better): the share
// of the box over a shape (0 to 100), plus 2 for every marker under it.
function coverage(box, index, samples = 10) {

    const nearby = index.polygons.filter(polygon => boxesOverlap(box, polygon.box));
    let score = 0;

    for (let i = 0; i < samples; i++) {
        for (let j = 0; j < samples; j++) {
            const point = { x: box.x + box.w * (i + 0.5) / samples, y: box.y + box.h * (j + 0.5) / samples };
            if (nearby.some(polygon =>
                point.x >= polygon.box.x && point.x <= polygon.box.x + polygon.box.w &&
                point.y >= polygon.box.y && point.y <= polygon.box.y + polygon.box.h &&
                inside(point, polygon.rings))) {
                score += 100 / (samples * samples);
            }
        }
    }

    index.points.forEach(point => { if (boxesOverlap(box, point)) score += 2; });

    return score;
}

function labelLayouts(name) {
    const words = name.split(/\s+/);
    const layouts = [[name]];
    if (words.length >= 2) {
        const middle = Math.ceil(words.length / 2);
        layouts.push([words.slice(0, middle).join(" "), words.slice(middle).join(" ")]);
    }
    if (words.length >= 3) layouts.push(words);
    return layouts;
}

// Spots to try inside a polygon, nearest to its middle first. The middle is
// the inside point with the most room around it.
function candidateSpots(rings) {

    const box = ringBox(rings[0]);
    const steps = 22;
    const spots = [];

    for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps; j++) {
            const point = { x: box.x + box.w * i / steps, y: box.y + box.h * j / steps };
            if (inside(point, rings)) spots.push(point);
        }
    }

    // Room around a point: distance to the nearest edge
    const room = point => {
        let best = Infinity;
        rings.forEach(ring => {
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const a = ring[j], b = ring[i];
                const dx = b.x - a.x, dy = b.y - a.y;
                const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
                best = Math.min(best, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
            }
        });
        return best;
    };

    if (!spots.length) return { middle: null, spots };

    const middle = spots.reduce((best, point) => {
        const r = room(point);
        return r > best.r ? { point, r } : best;
    }, { point: null, r: -1 }).point;

    spots.sort((a, b) =>
        Math.hypot(a.x - middle.x, a.y - middle.y) - Math.hypot(b.x - middle.x, b.y - middle.y));

    return { middle, spots: [middle, ...spots] };
}

// Decides where every neighborhood name goes, then draws them.
//   obstacles  boxes that names must not cover (markers, legend, ...)
function drawNeighborhoodLabels(ctx, layer, field, view, obstacles) {

    const unit = view.unit;
    const frame = view.frame;
    const lineHeight = 1.05;
    const padding = 3 * unit;
    const placed = [];

    const neighborhoods = [];
    layer.eachLayer(shape => {
        const name = shape.feature && shape.feature.properties[field];
        const part = name && largestPart(shape, view);
        if (part && boxesOverlap(ringBox(part.rings[0]), frame)) {
            neighborhoods.push({ name, ...part });
        }
    });

    // Tightest first
    neighborhoods.sort((a, b) => a.area - b.area);

    const inFrame = box =>
        box.x >= frame.x + padding && box.y >= frame.y + padding &&
        box.x + box.w <= frame.x + frame.w - padding && box.y + box.h <= frame.y + frame.h - padding;

    const blocked = box => placed.some(other => boxesOverlap(box, other));

    neighborhoods.forEach(({ name, rings, area }) => {

        const { spots } = candidateSpots(rings);
        if (!spots.length) return;

        // Bigger neighborhoods get bigger names, as in the ArcGIS layouts
        const preferred = Math.max(12 * unit, Math.min(30 * unit, Math.sqrt(area) * 0.1));
        const smallest = 8 * unit;
        const layouts = labelLayouts(name);

        const measure = size => {
            setFont(ctx, size);
            return layouts.map(lines => ({
                lines, size,
                w: Math.max(...lines.map(line => ctx.measureText(line).width)),
                h: lines.length * size * lineHeight
            }));
        };

        const boxAt = (spot, text) => ({ x: spot.x - text.w / 2, y: spot.y - text.h / 2, w: text.w, h: text.h });
        const padded = box => ({ x: box.x - padding, y: box.y - padding, w: box.w + 2 * padding, h: box.h + 2 * padding });
        const markersUnder = box => obstacles.filter(other => boxesOverlap(box, other)).length;

        let choice = null;

        // 1. Inside the neighborhood, covering nothing, as large as possible
        for (let size = preferred; size >= smallest && !choice; size -= Math.max(unit, size * 0.08)) {
            const texts = measure(size);
            for (const spot of spots) {
                for (const text of texts) {
                    const box = boxAt(spot, text);
                    if (inFrame(box) && !blocked(padded(box)) && !markersUnder(padded(box)) && boxInside(box, rings)) {
                        choice = { text, box };
                        break;
                    }
                }
                if (choice) break;
            }
        }

        // 2. Still inside, small, covering as few markers as possible
        if (!choice) {
            let fewest = Infinity;
            for (const text of measure(smallest)) {
                for (const spot of spots) {
                    const box = boxAt(spot, text);
                    if (!inFrame(box) || blocked(padded(box)) || !boxInside(box, rings)) continue;
                    const count = markersUnder(box);
                    if (count < fewest) { fewest = count; choice = { text, box }; }
                    if (count === 0) break;
                }
            }
        }

        // 3. Too small to hold its name: center it, if it is clear of others
        if (!choice) {
            const text = measure(smallest).pop();
            const box = boxAt(spots[0], text);
            if (inFrame(box) && !blocked(padded(box))) choice = { text, box };
        }

        if (!choice) return;
        placed.push(choice.box);

        const { text, box } = choice;
        setFont(ctx, text.size);
        ctx.fillStyle = "#000000";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        text.lines.forEach((line, index) => {
            ctx.fillText(line, box.x + box.w / 2, box.y + text.size * lineHeight * (index + 0.5));
        });
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    });
}


// ============================================================================
// 5. LEGEND
//
// The legend is a list of blocks (a heading and its lines), poured into one
// to three columns, and placed where it covers the least data.
// ============================================================================

function legendBlocks(map, layers) {

    const isOn = id => map.hasLayer(layers[id]);
    const blocks = [];
    const square = color => ({ kind: "square", color });

    // In the order of the sidebar's layer list
    const ids = LAYER_LIST
        .flatMap(section => section.items || section.community)
        .flatMap(item => item.group
            ? LAYERS.filter(config => config.group === item.group).map(config => config.id)
            : [item])
        .filter(isOn);

    const configs = ids.map(layerConfig);
    const scale = [...RISK_SCALE].reverse();

    configs.filter(c => c.type === "riskPolygons").forEach(() => blocks.push({
        title: "Census Tract",
        items: [
            ...scale.map(step => ({ swatch: square(step.color), text: step.label })),
            { swatch: square(TOP_TRACTS.color), text: TOP_TRACTS.label }
        ]
    }));

    configs.filter(c => c.type === "riskPoints").forEach(config => blocks.push({
        title: config.label,
        items: scale.map(step => ({
            swatch: { kind: "circle", color: step.color, style: config.style },
            text: step.label
        }))
    }));

    // Top 5 lists name each school, like the ArcGIS layouts
    configs.filter(c => c.type === "rankedPoints").forEach(config => {
        const numberColor = rankStyle(config.markerClass);
        const markers = layers[config.id].getLayers().sort((a, b) => markerRank(a) - markerRank(b));
        blocks.push({
            title: config.label,
            items: markers.map(marker => ({
                swatch: { kind: "rank", number: markerRank(marker), numberColor },
                text: marker.feature.properties.school_name
            }))
        });
    });

    const others = configs.filter(c => c.type === "symbolPoints" || c.type === "polygons");
    if (others.length) blocks.push({
        title: "Resources",
        items: others.map(config => ({
            swatch: config.type === "polygons"
                ? { kind: "polygon", style: config.style }
                : { kind: "symbol", shape: config.shape, color: config.color },
            text: config.label
        }))
    });

    const outlines = configs.filter(c => c.type === "outline");
    if (outlines.length) blocks.push({
        title: "Boundaries",
        items: outlines.map(config => ({
            swatch: { kind: "outline", style: config.style },
            text: config.legendLabel || config.label
        }))
    });

    return blocks;
}

function drawSwatch(ctx, swatch, x, y, size, unit) {

    const cx = x + size / 2, cy = y + size / 2;
    ctx.lineWidth = unit;
    ctx.strokeStyle = "#000000";

    switch (swatch.kind) {

        case "square":
            ctx.fillStyle = swatch.color;
            ctx.fillRect(x, y + size * 0.1, size * 1.3, size * 0.8);
            ctx.lineWidth = 0.5 * unit;
            ctx.strokeRect(x, y + size * 0.1, size * 1.3, size * 0.8);
            break;

        case "circle":
            ctx.beginPath();
            ctx.arc(cx, cy, size * 0.45, 0, Math.PI * 2);
            ctx.fillStyle = swatch.color;
            ctx.fill();
            ctx.lineWidth = Math.max(1, swatch.style.weight * 1.6) * unit;
            ctx.strokeStyle = swatch.style.color;
            ctx.stroke();
            break;

        case "rank":
            drawRank(ctx, cx, cy, size * 1.35, swatch.number, swatch.numberColor, unit * 1.2);
            break;

        case "symbol":
            drawSymbol(ctx, swatch.shape, swatch.color, cx, cy, size, unit);
            break;

        case "polygon":
            ctx.globalAlpha = swatch.style.fillOpacity;
            ctx.fillStyle = swatch.style.fillColor;
            ctx.fillRect(x, y + size * 0.1, size * 1.3, size * 0.8);
            ctx.globalAlpha = 1;
            ctx.lineWidth = swatch.style.weight * unit * 0.7;
            ctx.strokeStyle = swatch.style.color;
            ctx.strokeRect(x, y + size * 0.1, size * 1.3, size * 0.8);
            break;

        case "outline":
            ctx.lineWidth = Math.min(swatch.style.weight, 3) * unit * 0.8;
            ctx.strokeStyle = swatch.style.color;
            ctx.strokeRect(x, y + size * 0.2, size * 1.3, size * 0.6);
            break;
    }
}

// Works out the legend's columns and size without drawing it.
function layoutLegend(ctx, blocks, view) {

    const unit = view.unit;
    const sizes = {
        title: 15 * unit, text: 12 * unit, swatch: 15 * unit,
        line: 22 * unit, gap: 12 * unit, pad: 14 * unit, column: 26 * unit
    };

    const blockHeight = block =>
        sizes.title * 1.5 + block.items.length * sizes.line + sizes.gap;

    const blockWidth = block => {
        setFont(ctx, sizes.title, true);
        const titleWidth = ctx.measureText(block.title).width;
        setFont(ctx, sizes.text);
        return Math.max(titleWidth, ...block.items.map(item =>
            sizes.swatch * 1.3 + 8 * unit + ctx.measureText(item.text).width));
    };

    const total = blocks.reduce((sum, block) => sum + blockHeight(block), 0);
    const columnCount = Math.min(3, Math.max(1, Math.ceil(total / (view.frame.h * 0.42))));
    const target = total / columnCount;

    // Pour the blocks into columns of about equal height
    const columns = [[]];
    let height = 0;
    blocks.forEach(block => {
        if (height > 0 && height + blockHeight(block) / 2 > target && columns.length < columnCount) {
            columns.push([]);
            height = 0;
        }
        columns[columns.length - 1].push(block);
        height += blockHeight(block);
    });

    const widths = columns.map(column => Math.max(...column.map(blockWidth)));
    const heights = columns.map(column => column.reduce((sum, block) => sum + blockHeight(block), 0));

    return {
        columns, widths, sizes,
        w: widths.reduce((a, b) => a + b, 0) + sizes.column * (columns.length - 1) + sizes.pad * 2,
        h: Math.max(...heights) - sizes.gap + sizes.pad * 2
    };
}

function drawLegend(ctx, legend, box, unit) {

    const { sizes } = legend;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.lineWidth = 1.5 * unit;
    ctx.strokeStyle = "#000000";
    ctx.strokeRect(box.x, box.y, box.w, box.h);

    let x = box.x + sizes.pad;

    legend.columns.forEach((column, index) => {

        let y = box.y + sizes.pad;

        column.forEach(block => {

            setFont(ctx, sizes.title, true);
            ctx.fillStyle = "#000000";
            ctx.textBaseline = "top";
            ctx.fillText(block.title, x, y);
            y += sizes.title * 1.5;

            block.items.forEach(item => {
                drawSwatch(ctx, item.swatch, x, y + (sizes.line - sizes.swatch) / 2 - 2 * unit, sizes.swatch, unit);
                setFont(ctx, sizes.text);
                ctx.fillStyle = "#000000";
                ctx.textBaseline = "middle";
                ctx.fillText(item.text, x + sizes.swatch * 1.3 + 8 * unit, y + sizes.line / 2 - 2 * unit);
                y += sizes.line;
            });

            y += sizes.gap;
        });

        x += legend.widths[index] + sizes.column;
    });

    ctx.textBaseline = "alphabetic";
}

// ============================================================================
// 6. SCALE BAR, NORTH ARROW, CREDIT BOX
// ============================================================================

const METERS_PER_MILE = 1609.344;

// The scale bar's length, in miles and image pixels, and its box size.
function scaleBarSize(view) {

    const unit = view.unit;
    const latitude = view.center.lat * Math.PI / 180;
    const metersPerPixel = 40075016.686 * Math.cos(latitude) / (256 * Math.pow(2, view.zoom));

    // A round number of miles about a quarter of the map wide, chosen so the
    // quarter and half marks are round too (0, 2.5, 5, 10 Miles)
    const target = view.frame.w * 0.25 * metersPerPixel / METERS_PER_MILE;
    const step = Math.pow(10, Math.floor(Math.log10(target)));
    const miles = [1, 2, 4, 10].map(n => n * step).filter(n => n <= target).pop() || step;
    const length = miles * METERS_PER_MILE / metersPerPixel;

    return { miles, length, w: length + 80 * unit, h: 56 * unit };
}

// The north arrow sits above the middle of the scale bar, and the two move
// together. They go where they cover the least data (ideally only
// basemap), preferring spots centered under the map and near the bottom.
function placeScaleAndArrow(view, index, reserved) {

    const unit = view.unit;
    const frame = view.frame;
    const bar = scaleBarSize(view);
    const arrow = { w: 44 * unit, h: 104 * unit };
    const gap = 10 * unit;
    const margin = 20 * unit;

    const group = { w: bar.w, h: arrow.h + gap + bar.h };

    let best = null;

    for (let y = frame.y + frame.h - margin - group.h; y >= frame.y + margin; y -= group.h / 3) {
        for (let x = frame.x + margin; x <= frame.x + frame.w - margin - group.w; x += 30 * unit) {

            const box = { x, y, w: group.w, h: group.h };
            if (reserved.some(other => boxesOverlap(box, other))) continue;

            const offCenter = Math.abs(x + group.w / 2 - (frame.x + frame.w / 2)) / (frame.w / 2);
            const fromBottom = (frame.y + frame.h - y - group.h) / frame.h;
            const score = coverage(box, index, 8) * 3 + offCenter * 40 + fromBottom * 25;

            if (!best || score < best.score) best = { box, score };
        }
    }

    const box = best ? best.box : {
        x: frame.x + (frame.w - group.w) / 2, y: frame.y + frame.h - margin - group.h, w: group.w, h: group.h
    };

    const barBox = { ...bar, x: box.x, y: box.y + arrow.h + gap };

    return {
        box,
        bar: barBox,
        // Centered on the middle of the bar's line (see drawScaleBar)
        arrow: { x: barBox.x + 22 * unit + bar.length / 2, y: box.y, w: arrow.w, h: arrow.h }
    };
}

function drawScaleBar(ctx, bar, unit) {

    const { miles, length } = bar;
    const left = bar.x + 22 * unit, line = bar.y + bar.h * 0.66;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(bar.x, bar.y, bar.w, bar.h);

    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 1.5 * unit;
    ctx.beginPath();
    ctx.moveTo(left, line);
    ctx.lineTo(left + length, line);
    for (let i = 0; i <= 8; i++) {
        const tick = i % 2 === 0 ? 9 : 5;
        ctx.moveTo(left + length * i / 8, line);
        ctx.lineTo(left + length * i / 8, line - tick * unit);
    }
    ctx.stroke();

    const label = value => String(Math.round(value * 100) / 100);

    setFont(ctx, 12 * unit);
    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    [0, 0.25, 0.5, 1].forEach(share => {
        const text = label(miles * share) + (share === 1 ? " Miles" : "");
        ctx.fillText(text, left + length * share + (share === 1 ? 14 * unit : 0), line - 14 * unit);
    });
    ctx.textAlign = "left";
}

// "N" over a black arrowhead. x is its middle, y its top.
function drawNorthArrow(ctx, arrow, unit) {

    const { x, y, w, h } = arrow;
    const letter = 32 * unit;

    setFont(ctx, letter);
    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("N", x, y);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    const top = y + letter + 6 * unit;
    const bottom = y + h;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + w / 2, bottom);
    ctx.lineTo(x, bottom - (bottom - top) * 0.2);
    ctx.lineTo(x - w / 2, bottom);
    ctx.closePath();
    ctx.fill();
}

// The logo box in the bottom right. Returns null when there is no logo and
// no credit line.
function creditBox(view, logo, credit) {

    if (!logo && !credit) return null;

    const unit = view.unit;
    const w = 380 * unit;
    const logoHeight = logo ? w * 0.86 * logo.height / logo.width : 0;
    const h = 24 * unit + logoHeight + (credit ? 40 * unit : 0);

    return {
        x: view.frame.x + view.frame.w - w - 14 * unit,
        y: view.frame.y + view.frame.h - h - 14 * unit,
        w, h, logoHeight
    };
}

function drawCredit(ctx, box, logo, credit, unit) {

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(box.x, box.y, box.w, box.h);

    if (logo) {
        const logoWidth = box.w * 0.86;
        ctx.drawImage(logo, box.x + (box.w - logoWidth) / 2, box.y + 12 * unit, logoWidth, box.logoHeight);
    }

    if (credit) {
        setFont(ctx, 22 * unit);
        ctx.fillStyle = "#000000";
        ctx.textAlign = "center";
        ctx.fillText(credit, box.x + box.w / 2, box.y + box.h - 18 * unit);
        ctx.textAlign = "left";
    }
}


// ============================================================================
// 7. BUILDING THE IMAGE
// ============================================================================

// Draws the map as it is now and returns the canvas.
//
//   settings  title, subtitle    text across the top (subtitle may be "")
//             width, height      image size in pixels
//             legend, labels,    true to include the legend, neighborhood
//             logo               names and logo box
export async function exportMap(map, layers, settings) {

    const { width, height, title, subtitle } = settings;

    // Sizes below are for a 2200 x 1700 px page and scale with the page
    const unit = Math.min(width, height) / 1700;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    // ---- Title ---------------------------------------------------------------

    const titleHeight = (subtitle ? 140 : 100) * unit;

    // Shrinks the text until it fits across the page
    const fitText = (text, size, minimum) => {
        setFont(ctx, size);
        while (ctx.measureText(text).width > width - 60 * unit && size > minimum) {
            setFont(ctx, --size);
        }
    };

    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    fitText(title, 50 * unit, 20 * unit);
    ctx.fillText(title, width / 2, 54 * unit);
    if (subtitle) {
        ctx.fillStyle = "#333333";
        fitText(subtitle, 28 * unit, 14 * unit);
        ctx.fillText(subtitle, width / 2, 104 * unit);
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    // ---- What the image shows -------------------------------------------------
    // The current view. When all of Denver is on screen, the image is cropped
    // to Denver instead, as in the ArcGIS layouts.

    const frame = { x: 14 * unit, y: titleHeight, w: width - 28 * unit, h: height - titleHeight - 14 * unit };
    const crs = map.options.crs;

    const denver = layers[MAP.fitToLayer].getBounds();
    const showDenver = map.getBounds().contains(denver);
    const area = showDenver ? denver.pad(0.03) : map.getBounds();

    const corner1 = crs.latLngToPoint(area.getNorthWest(), 0);
    const corner2 = crs.latLngToPoint(area.getSouthEast(), 0);
    const zoom = Math.log2(Math.min(
        frame.w / (corner2.x - corner1.x),
        frame.h / (corner2.y - corner1.y)));

    const center = area.getCenter();
    const origin = crs.latLngToPoint(center, zoom).subtract(L.point(frame.w / 2, frame.h / 2));

    // Sizes on the page, whatever the zoom: thin lines and large markers,
    // as in the ArcGIS layouts. A screen pixel becomes this many image pixels.
    const lineScale = 0.65 * unit;
    const markerScale = 2.1 * unit;

    const view = {
        frame, zoom, center, origin, lineScale, markerScale, unit,
        toPixel: latlng => {
            const point = crs.latLngToPoint(L.latLng(latlng), zoom);
            return { x: frame.x + point.x - origin.x, y: frame.y + point.y - origin.y };
        }
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(frame.x, frame.y, frame.w, frame.h);
    ctx.clip();
    ctx.fillStyle = "#eeeeee";
    ctx.fillRect(frame.x, frame.y, frame.w, frame.h);

    // ---- Where the legend, scale bar and credit go ----------------------------
    // Decided before drawing, so the neighborhood names can stay clear of them.

    const index = buildDataIndex(map, layers, view);

    const attributions = [];
    map.eachLayer(layer => {
        if (layer instanceof L.TileLayer && layer.options.attribution) {
            attributions.push(layer.options.attribution);
        }
    });
    const attribution = attributions.join(" | ").replace(/<[^>]+>/g, "")
        .replace(/&copy;/g, "©").replace(/&mdash;/g, "—").replace(/&amp;/g, "&");

    const logo = settings.logo && EXPORT.logo ? await loadImage(EXPORT.logo) : null;
    const creditText = settings.logo ? EXPORT.credit : "";
    const credit = creditBox(view, logo, creditText);

    setFont(ctx, 10 * unit);
    const attributionWidth = ctx.measureText(attribution).width;
    const attributionRight = credit ? credit.x - 10 * unit : frame.x + frame.w - 10 * unit;
    const attributionBox = {
        x: attributionRight - attributionWidth, y: frame.y + frame.h - 22 * unit,
        w: attributionWidth, h: 22 * unit
    };

    const reserved = credit ? [credit, attributionBox] : [attributionBox];
    const creditTop = credit ? credit.y : frame.y + frame.h;

    let legend = null, legendBox = null;
    const blocks = settings.legend ? legendBlocks(map, layers) : [];

    if (blocks.length) {

        legend = layoutLegend(ctx, blocks, view);
        const margin = 18 * unit;
        const right = frame.x + frame.w - legend.w - margin;
        const middle = frame.y + (frame.h - legend.h) / 2;

        const options = [
            { x: right, y: middle },                                   // as in the ArcGIS layouts
            { x: right, y: frame.y + margin },
            { x: frame.x + margin, y: frame.y + margin },
            { x: frame.x + margin, y: middle },
            { x: right, y: creditTop - legend.h - margin }
        ]
            .map(spot => ({ ...spot, w: legend.w, h: legend.h }))
            .filter(box => box.y >= frame.y && !reserved.some(other => boxesOverlap(box, other)));

        legendBox = (options.length ? options : [{ x: right, y: frame.y + margin, w: legend.w, h: legend.h }])
            .map(box => ({ box, score: coverage(box, index, 14) }))
            .sort((a, b) => a.score - b.score)[0].box;

        reserved.push(legendBox);
    }

    const scaleAndArrow = placeScaleAndArrow(view, index, reserved);
    reserved.push(scaleAndArrow.box);

    // ---- Everything on the map, in its drawing order -------------------------

    const paneOf = layer => {
        let pane = layer.options.pane;
        if (layer.eachLayer) layer.eachLayer(shape => { pane = shape.options.pane || pane; });
        return PANE_Z[pane] ?? 400;
    };

    const steps = [];

    map.eachLayer(layer => {
        if (layer instanceof L.TileLayer) {
            steps.push({ z: paneOf(layer), draw: () => drawTiles(ctx, layer, view) });
        }
    });

    LAYERS.filter(config => map.hasLayer(layers[config.id])).forEach(config => {
        steps.push({ z: paneOf(layers[config.id]), draw: () => drawLayer(ctx, config, layers[config.id], view) });
        if (config.labelField && settings.labels) {
            steps.push({ z: PANE_Z.labelPane, draw: () =>
                drawNeighborhoodLabels(ctx, layers[config.id], config.labelField, view,
                    [...index.points, ...reserved]) });
        }
    });

    for (const step of steps.sort((a, b) => a.z - b.z)) {
        await step.draw();
    }

    // ---- Legend, scale bar, north arrow, credit ------------------------------

    if (legend) drawLegend(ctx, legend, legendBox, unit);
    drawScaleBar(ctx, scaleAndArrow.bar, unit);
    drawNorthArrow(ctx, scaleAndArrow.arrow, unit);
    if (credit) drawCredit(ctx, credit, logo, creditText, unit);

    // Basemap credit, required by the tile providers
    setFont(ctx, 10 * unit);
    ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
    ctx.fillText(attribution, attributionBox.x, frame.y + frame.h - 8 * unit);

    ctx.restore();

    ctx.lineWidth = 2 * unit;
    ctx.strokeStyle = "#000000";
    ctx.strokeRect(frame.x, frame.y, frame.w, frame.h);

    return canvas;
}

// ---- Files --------------------------------------------------------------------

const toBlob = (canvas, type, quality) => new Promise((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("Could not create the image."))),
        type, quality));

// A one-page PDF holding the map as a JPG, at the page's real size.
async function pdfFromCanvas(canvas, pageInches, title) {

    const jpg = new Uint8Array(await (await toBlob(canvas, "image/jpeg", EXPORT.quality)).arrayBuffer());
    const [pageWidth, pageHeight] = pageInches.map(inches => inches * 72);    // PDF points
    const text = value => String(value).replace(/[\\()]/g, "\\$&").replace(/[^\x20-\x7e]/g, "-");

    const draw = "q " + pageWidth + " 0 0 " + pageHeight + " 0 0 cm /Map Do Q";
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pageWidth + " " + pageHeight + "] " +
            "/Resources << /XObject << /Map 5 0 R >> >> /Contents 4 0 R >>",
        "<< /Length " + draw.length + " >>\nstream\n" + draw + "\nendstream",
        null,                                                       // the picture, below
        "<< /Title (" + text(title) + ") /Creator (Denver Social Vulnerability Map) >>"
    ];

    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [];
    let length = 0;
    const add = part => {
        const bytes = typeof part === "string" ? encoder.encode(part) : part;
        parts.push(bytes);
        length += bytes.length;
    };

    add("%PDF-1.4\n");
    objects.forEach((object, index) => {
        offsets.push(length);
        add((index + 1) + " 0 obj\n");
        if (object) {
            add(object);
        } else {
            add("<< /Type /XObject /Subtype /Image /Width " + canvas.width + " /Height " + canvas.height +
                " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + jpg.length +
                " >>\nstream\n");
            add(jpg);
            add("\nendstream");
        }
        add("\nendobj\n");
    });

    const xref = length;
    add("xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n" +
        offsets.map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join(""));
    add("trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R /Info 6 0 R >>\nstartxref\n" +
        xref + "\n%%EOF\n");

    return new Blob(parts, { type: "application/pdf" });
}


// ============================================================================
// 8. THE DOWNLOAD BUTTON AND ITS OPTIONS
//
// The button opens a window (the <dialog> in index.html) asking for the
// title, file type, page size and what to include. The last choices are
// remembered in the browser for next time.
// ============================================================================

const SAVED_CHOICES = "dpsMapDownload";

function readChoices(form) {
    const value = name => form.elements[name].value;
    const checked = name => form.elements[name].checked;
    return {
        title: value("title").trim() || EXPORT.defaultTitle,
        subtitle: value("subtitle").trim(),
        format: value("format"),
        page: value("page"),
        quality: value("quality"),
        legend: checked("legend"),
        labels: checked("labels"),
        logo: checked("logo")
    };
}

function fillChoices(form, choices) {
    Object.entries(choices).forEach(([name, value]) => {
        const field = form.elements[name];
        if (!field) return;
        if (field.type === "checkbox") field.checked = value;
        else if (field.querySelector && field.querySelector('option[value="' + value + '"]')) field.value = value;
        else if (field.type === "text") field.value = value;
    });
}

// Page size in pixels for the chosen paper and quality, kept small enough
// for every browser to draw.
function pixelSize(choices) {

    const page = EXPORT.pages[choices.page] || Object.values(EXPORT.pages)[0];
    const dpi = EXPORT.quality_dpi[choices.quality] || 300;

    let scale = dpi;
    const limit = 16000000;                                      // pixels (Safari's limit)
    if (page.inches[0] * page.inches[1] * scale * scale > limit) {
        scale = Math.floor(Math.sqrt(limit / (page.inches[0] * page.inches[1])));
    }

    return { width: Math.round(page.inches[0] * scale), height: Math.round(page.inches[1] * scale), inches: page.inches };
}

export function addExportButton(map, layers) {

    const button = document.getElementById("exportButton");
    const status = document.getElementById("exportStatus");
    const dialog = document.getElementById("exportDialog");
    const form = document.getElementById("exportForm");

    // Paper sizes come from EXPORT.pages in js/config.js
    form.elements.page.innerHTML = Object.entries(EXPORT.pages)
        .map(([id, page]) => '<option value="' + id + '">' + page.label + '</option>')
        .join("");

    // Starting choices: the defaults, then whatever was used last time
    fillChoices(form, { title: EXPORT.defaultTitle, ...EXPORT.defaultChoices });
    try {
        fillChoices(form, JSON.parse(localStorage.getItem(SAVED_CHOICES)) || {});
    } catch (error) { /* nothing saved yet */ }

    button.disabled = false;

    button.addEventListener("click", () => {
        dialog.showModal();
        form.elements.title.select();
    });

    form.addEventListener("submit", async event => {

        // "Cancel" just closes the window
        if (event.submitter && event.submitter.value === "cancel") return;

        event.preventDefault();
        dialog.close();

        const choices = readChoices(form);
        try { localStorage.setItem(SAVED_CHOICES, JSON.stringify(choices)); } catch (error) { /* private mode */ }

        button.disabled = true;
        status.textContent = "Building the " + choices.format.toUpperCase() + "… this can take a few seconds.";

        try {
            const size = pixelSize(choices);
            const canvas = await exportMap(map, layers, { ...choices, ...size });

            const blob =
                choices.format === "pdf" ? await pdfFromCanvas(canvas, size.inches, choices.title) :
                choices.format === "png" ? await toBlob(canvas, "image/png") :
                await toBlob(canvas, "image/jpeg", EXPORT.quality);

            // File name from the title, e.g. "Social_Vulnerability_Index_Denver_2026-12-28.pdf"
            const name = choices.title.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_").slice(0, 80) ||
                EXPORT.fileName;
            const date = new Date().toISOString().slice(0, 10);

            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = name + "_" + date + "." + choices.format;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(link.href), 10000);

            status.textContent = "Downloaded " + link.download + ".";
        } catch (error) {
            console.error("Map export failed:", error);
            status.textContent = "The map could not be made. Try again in a moment.";
        } finally {
            button.disabled = false;
        }
    });
}
