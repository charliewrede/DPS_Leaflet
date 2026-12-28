// ============================================================================
// EXPORT
//
// Draws a static, print-ready copy of the map as it is right now (same view,
// same layers switched on, same basemap) and downloads it as a JPG. The
// layout copies the ArcGIS layouts: title across the top, legend inside the
// map, north arrow, scale bar, and a logo / credit box.
//
// The image is drawn from the map's own data onto a large canvas, rather
// than taking a screenshot, so it stays sharp at print size. Settings are in
// EXPORT in js/config.js.
//
// CONTENTS
//   1. Page layout and drawing helpers
//   2. Basemap tiles
//   3. Map layers ............... polygons, lines, circles, symbols
//   4. Neighborhood labels
//   5. Legend
//   6. Scale bar, north arrow, credit box
//   7. Building the image ....... exportMap()
//   8. The sidebar button ....... addExportButton()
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
// 4. NEIGHBORHOOD LABELS
// ============================================================================

// Projected outer rings and holes of a polygon's largest piece.
function largestPart(shape, view) {

    const latlngs = shape.getLatLngs();
    const parts = L.LineUtil.isFlat(latlngs[0]) ? [latlngs] : latlngs;

    const area = ring => Math.abs(ring.reduce((sum, point, index) => {
        const next = ring[(index + 1) % ring.length];
        return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2);

    return parts
        .map(part => part.map(ring => ring.map(view.toPixel)))
        .map(rings => ({ rings, area: area(rings[0]) }))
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

// How far the polygon reaches left/right and up/down from a point inside it.
function spanAt(point, rings) {

    const hits = { x: [], y: [] };

    rings.forEach(ring => {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i], b = ring[j];
            if ((a.y > point.y) !== (b.y > point.y)) {
                hits.x.push(a.x + (point.y - a.y) * (b.x - a.x) / (b.y - a.y));
            }
            if ((a.x > point.x) !== (b.x > point.x)) {
                hits.y.push(a.y + (point.x - a.x) * (b.y - a.y) / (b.x - a.x));
            }
        }
    });

    const span = (values, center) => {
        const before = Math.max(...values.filter(v => v <= center), -Infinity);
        const after = Math.min(...values.filter(v => v > center), Infinity);
        return 2 * Math.min(center - before, after - center);
    };

    return { w: span(hits.x, point.x), h: span(hits.y, point.y) };
}

// The point inside the polygon with the most room around it.
function roomiestPoint(rings) {

    const xs = rings[0].map(p => p.x), ys = rings[0].map(p => p.y);
    const left = Math.min(...xs), top = Math.min(...ys);
    const width = Math.max(...xs) - left, height = Math.max(...ys) - top;

    let best = null;

    for (let i = 1; i < 16; i++) {
        for (let j = 1; j < 16; j++) {
            const point = { x: left + width * i / 16, y: top + height * j / 16 };
            if (!inside(point, rings)) continue;
            const span = spanAt(point, rings);
            const room = Math.min(span.w / 2.5, span.h);    // labels are wide
            if (!best || room > best.room) best = { point, span, room };
        }
    }

    return best;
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

function drawNeighborhoodLabels(ctx, layer, field, view) {

    const unit = view.unit;
    const placed = [];
    const frame = view.frame;

    layer.eachLayer(shape => {

        const name = shape.feature && shape.feature.properties[field];
        if (!name) return;

        const part = largestPart(shape, view);
        const spot = part && roomiestPoint(part.rings);
        if (!spot) return;

        const { point, span } = spot;
        if (point.x < frame.x || point.x > frame.x + frame.w ||
            point.y < frame.y || point.y > frame.y + frame.h) return;

        // Bigger neighborhoods get bigger names, as in the ArcGIS layouts
        const preferred = Math.max(12 * unit, Math.min(30 * unit, Math.sqrt(part.area) * 0.1));

        let choice = null;

        for (let size = preferred; size >= 7 * unit && !choice; size -= unit) {
            setFont(ctx, size);
            for (const lines of labelLayouts(name)) {
                const width = Math.max(...lines.map(line => ctx.measureText(line).width));
                const height = lines.length * size * 1.05;
                if (width <= span.w * 0.92 && height <= span.h * 0.9) {
                    choice = { size, lines, width, height };
                    break;
                }
            }
        }

        // Nothing fits: still name it, small and one word per line
        if (!choice) {
            const size = 7 * unit;
            setFont(ctx, size);
            const lines = labelLayouts(name).pop();
            choice = {
                size, lines,
                width: Math.max(...lines.map(line => ctx.measureText(line).width)),
                height: lines.length * size * 1.05
            };
        }

        const box = {
            x: point.x - choice.width / 2, y: point.y - choice.height / 2,
            w: choice.width, h: choice.height
        };

        if (placed.some(other => boxesOverlap(box, other))) return;
        placed.push(box);

        setFont(ctx, choice.size);
        ctx.fillStyle = "#000000";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        choice.lines.forEach((line, index) => {
            ctx.fillText(line, point.x, box.y + choice.size * 1.05 * (index + 0.5));
        });
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    });
}


// ============================================================================
// 5. LEGEND
//
// The legend is a list of blocks (a heading and its lines), poured into one
// to three columns, and placed in the corner of the map with the least data.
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

// How much of the map's data a box would cover (lower is better).
function coverage(box, map, layers, view) {

    let score = 0;
    const samples = 14;

    // Polygon layers: share of sample points that land on a shape
    const polygons = [];
    LAYERS.filter(c => map.hasLayer(layers[c.id]) && (c.type === "riskPolygons" || c.type === "polygons"))
        .forEach(config => layers[config.id].eachLayer(shape => {
            const bounds = shape.getBounds();
            const a = view.toPixel(bounds.getNorthWest()), b = view.toPixel(bounds.getSouthEast());
            if (boxesOverlap(box, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y })) {
                polygons.push(largestPart(shape, view).rings);
            }
        }));

    for (let i = 0; i < samples; i++) {
        for (let j = 0; j < samples; j++) {
            const point = { x: box.x + box.w * (i + 0.5) / samples, y: box.y + box.h * (j + 0.5) / samples };
            if (polygons.some(rings => inside(point, rings))) score += 100 / (samples * samples);
        }
    }

    // Point layers: each point hidden counts
    LAYERS.filter(c => map.hasLayer(layers[c.id]) && /Points$/.test(c.type))
        .forEach(config => layers[config.id].eachLayer(shape => {
            const p = view.toPixel(shape.getLatLng());
            if (p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h) score += 2;
        }));

    return score;
}


// ============================================================================
// 6. SCALE BAR, NORTH ARROW, CREDIT BOX
// ============================================================================

const METERS_PER_MILE = 1609.344;

function scaleBarBox(ctx, view) {

    const unit = view.unit;
    const latitude = view.center.lat * Math.PI / 180;
    const metersPerPixel = 40075016.686 * Math.cos(latitude) / (256 * Math.pow(2, view.zoom));

    // A round number of miles about a third of the map wide, chosen so the
    // quarter and half marks are round too (0, 2.5, 5, 10 Miles)
    const target = view.frame.w * 0.3 * metersPerPixel / METERS_PER_MILE;
    const step = Math.pow(10, Math.floor(Math.log10(target)));
    const miles = [1, 2, 4, 10].map(n => n * step).filter(n => n <= target).pop() || step;
    const length = miles * METERS_PER_MILE / metersPerPixel;

    const box = { w: length + 80 * unit, h: 60 * unit };
    box.x = view.frame.x + view.frame.w * 0.16;
    box.y = view.frame.y + view.frame.h - box.h - 18 * unit;

    return { box, miles, length };
}

function drawScaleBar(ctx, bar, unit) {

    const { box, miles, length } = bar;
    const left = box.x + 22 * unit, line = box.y + box.h * 0.62;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(box.x, box.y, box.w, box.h);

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

function drawNorthArrow(ctx, x, y, unit) {

    const height = 100 * unit, width = 46 * unit;

    setFont(ctx, 34 * unit);
    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.fillText("N", x, y + 30 * unit);
    ctx.textAlign = "left";

    const top = y + 44 * unit;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + width / 2, top + height);
    ctx.lineTo(x, top + height * 0.82);
    ctx.lineTo(x - width / 2, top + height);
    ctx.closePath();
    ctx.fill();

    return { x: x - width / 2, y, w: width, h: height + 44 * unit };
}

function creditBox(view, logo) {
    const unit = view.unit;
    const w = 380 * unit;
    const logoHeight = logo ? w * 0.86 * logo.height / logo.width : 0;
    const h = logoHeight + 60 * unit;
    return {
        x: view.frame.x + view.frame.w - w - 14 * unit,
        y: view.frame.y + view.frame.h - h - 14 * unit,
        w, h, logoHeight
    };
}

function drawCredit(ctx, box, logo, unit) {

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(box.x, box.y, box.w, box.h);

    if (logo) {
        const logoWidth = box.w * 0.86;
        ctx.drawImage(logo, box.x + (box.w - logoWidth) / 2, box.y + 12 * unit, logoWidth, box.logoHeight);
    }

    setFont(ctx, 22 * unit);
    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.fillText(EXPORT.credit, box.x + box.w / 2, box.y + box.h - 18 * unit);
    ctx.textAlign = "left";
}


// ============================================================================
// 7. BUILDING THE IMAGE
// ============================================================================

// Returns a JPG of the map as it is now, as a Blob.
export async function exportMap(map, layers, title) {

    const width = EXPORT.width, height = EXPORT.height;
    const unit = width / 2200;            // sizes below are for a 2200 px page

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    // ---- Title ---------------------------------------------------------------

    const titleHeight = 100 * unit;
    let titleSize = 50 * unit;
    setFont(ctx, titleSize);
    while (ctx.measureText(title).width > width - 60 * unit && titleSize > 20 * unit) {
        setFont(ctx, --titleSize);
    }
    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(title, width / 2, titleHeight / 2 + 4 * unit);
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

    // ---- Everything on the map, in its drawing order -------------------------

    const paneOf = layer => {
        let pane = layer.options.pane;
        if (layer.eachLayer) layer.eachLayer(shape => { pane = shape.options.pane || pane; });
        return PANE_Z[pane] ?? 400;
    };

    const steps = [];
    const attributions = [];

    map.eachLayer(layer => {
        if (layer instanceof L.TileLayer) {
            steps.push({ z: paneOf(layer), draw: () => drawTiles(ctx, layer, view) });
            if (layer.options.attribution) attributions.push(layer.options.attribution);
        }
    });

    LAYERS.filter(config => map.hasLayer(layers[config.id])).forEach(config => {
        steps.push({ z: paneOf(layers[config.id]), draw: () => drawLayer(ctx, config, layers[config.id], view) });
        if (config.labelField) {
            steps.push({ z: PANE_Z.labelPane, draw: () =>
                drawNeighborhoodLabels(ctx, layers[config.id], config.labelField, view) });
        }
    });

    for (const step of steps.sort((a, b) => a.z - b.z)) {
        await step.draw();
    }

    // ---- Legend, scale bar, north arrow, credit ------------------------------

    const logo = EXPORT.logo ? await loadImage(EXPORT.logo) : null;
    const credit = creditBox(view, logo);
    const bar = scaleBarBox(ctx, view);
    const arrowX = bar.box.x + bar.box.w / 2;
    const arrowBox = { x: arrowX - 30 * unit, y: bar.box.y - 160 * unit, w: 60 * unit, h: 150 * unit };
    const reserved = [credit, bar.box, arrowBox];

    const blocks = legendBlocks(map, layers);

    if (blocks.length) {

        const legend = layoutLegend(ctx, blocks, view);
        const margin = 18 * unit;
        const right = frame.x + frame.w - legend.w - margin;
        const middle = frame.y + (frame.h - legend.h) / 2;

        const options = [
            { x: right, y: middle },                                   // as in the ArcGIS layouts
            { x: right, y: frame.y + margin },
            { x: frame.x + margin, y: frame.y + margin },
            { x: frame.x + margin, y: middle },
            { x: right, y: credit.y - legend.h - margin }
        ]
            .map(spot => ({ ...spot, w: legend.w, h: legend.h }))
            .filter(box => box.y >= frame.y && !reserved.some(other => boxesOverlap(box, other)));

        const best = (options.length ? options : [{ x: right, y: frame.y + margin, w: legend.w, h: legend.h }])
            .map(box => ({ box, score: coverage(box, map, layers, view) }))
            .sort((a, b) => a.score - b.score)[0].box;

        drawLegend(ctx, legend, best, unit);
    }

    drawScaleBar(ctx, bar, unit);
    drawNorthArrow(ctx, arrowX, arrowBox.y, unit);
    drawCredit(ctx, credit, logo, unit);

    // Basemap credit, required by the tile providers
    const attribution = attributions.join(" | ").replace(/<[^>]+>/g, "")
        .replace(/&copy;/g, "©").replace(/&mdash;/g, "—").replace(/&amp;/g, "&");
    setFont(ctx, 10 * unit);
    ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
    ctx.textAlign = "right";
    ctx.fillText(attribution, credit.x - 10 * unit, frame.y + frame.h - 8 * unit);
    ctx.textAlign = "left";

    ctx.restore();

    ctx.lineWidth = 2 * unit;
    ctx.strokeStyle = "#000000";
    ctx.strokeRect(frame.x, frame.y, frame.w, frame.h);

    return new Promise((resolve, reject) =>
        canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("Could not create the image."))),
            "image/jpeg", EXPORT.quality));
}


// ============================================================================
// 8. THE SIDEBAR BUTTON
// ============================================================================

export function addExportButton(map, layers) {

    const titleInput = document.getElementById("exportTitle");
    const button = document.getElementById("exportButton");
    const status = document.getElementById("exportStatus");

    titleInput.value = EXPORT.defaultTitle;
    button.disabled = false;

    button.addEventListener("click", async () => {

        button.disabled = true;
        status.textContent = "Building the image… this can take a few seconds.";

        try {
            const title = titleInput.value.trim() || EXPORT.defaultTitle;
            const blob = await exportMap(map, layers, title);

            const link = document.createElement("a");
            const date = new Date().toISOString().slice(0, 10);
            link.href = URL.createObjectURL(blob);
            link.download = EXPORT.fileName + "_" + date + ".jpg";
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(link.href), 10000);

            status.textContent = "Downloaded. It shows the current view and the layers that are on.";
        } catch (error) {
            console.error("Map export failed:", error);
            status.textContent = "The image could not be made. Try again in a moment.";
        } finally {
            button.disabled = false;
        }
    });
}
