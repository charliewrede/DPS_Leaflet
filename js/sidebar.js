// ============================================================================
// SIDEBAR
//
// Fills in the panel on the left of the map. The fixed parts (title, section
// headings) are in index.html; everything that depends on the data or on
// js/config.js is built here, along with the legend on the map.
//
// CONTENTS
//   1. Symbols ............. the small swatch beside each layer name
//   2. Citywide figures .... addStats()
//   3. Basemap buttons ..... addBasemapButtons()
//   4. Layer list .......... addLayerList()
//   5. Legend on the map ... addLegend()
//   6. Sources ............. addSources()
//   7. Small screens ....... addPanelButton()
// ============================================================================

import { LAYERS, GROUPS, LAYER_LIST, RISK_SCALE, TOP_TRACTS } from "./config.js";
import { DESCRIPTIONS, SOURCES } from "./descriptions.js";
import { symbolHtml } from "./layers.js";

const INFO_ICON =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/>' +
    '<circle cx="12" cy="7.6" r=".9" fill="currentColor"/></svg>';

const layerConfig = id => LAYERS.find(config => config.id === id);

const groupLayers = group => LAYERS.filter(config => config.group === group);

function createElement(className, html) {
    const element = document.createElement("div");
    element.className = className;
    element.innerHTML = html;
    return element;
}


// ============================================================================
// 1. SYMBOLS
// ============================================================================

// The five risk colors side by side, low to high.
const riskGradient = () => {
    const colors = [...RISK_SCALE].reverse().map(step => step.color);
    return "linear-gradient(90deg," + colors.join(",") + ")";
};

function swatch(config) {

    const style = config.style;

    switch (config.type) {

        case "riskPolygons":
            return '<span class="sw" style="background:' + riskGradient() + '"></span>';

        case "riskPoints":
            return '<span class="dot" style="background:' + riskGradient() + '"></span>';

        case "rankedPoints":
            return '<span class="school-rank-legend ' + config.legendClass + '">' +
                '<span class="legend-letter">' + config.legendLetter + '</span></span>';

        case "outline":
            return '<span class="line-symbol" style="border-top-width:' +
                Math.min(style.weight, 3) + 'px;border-color:' + style.color + '"></span>';

        case "polygons":
            return '<span class="sw" style="background:' + style.fillColor +
                ';border:2px solid ' + style.color + ';opacity:' + style.fillOpacity + '"></span>';

        default:
            return '<span class="symbol-swatch">' +
                symbolHtml(config.color, config.shape) + '</span>';
    }
}


// ============================================================================
// 2. CITYWIDE FIGURES
// ============================================================================

// Number of features currently held by a layer (after its filter).
const count = layer => layer.getLayers().length;

export function addStats(layers) {

    const stat = (color, value, label) =>
        '<div class="stat" style="border-left-color:' + color + '">' +
        '<div class="v">' + value.toLocaleString() + '</div>' +
        '<div class="l">' + label + '</div></div>';

    // Every layer in "Additional community layers", counting each layer
    // inside a group (e.g. each kind of recreation court)
    const communityIds = LAYER_LIST
        .flatMap(section => section.community || [])
        .flatMap(item => item.group ? groupLayers(item.group).map(config => config.id) : [item]);
    const communityPoints = communityIds.reduce((total, id) => total + count(layers[id]), 0);

    // Every place on the map: schools, treatment facilities and the
    // community layers. The Top 5 schools are already among the schools.
    const totalPoints = count(layers.schools) + count(layers.sudFacilities) + communityPoints;

    // The schools in a Top 5 layer, in the order of their numbers on the map
    const topFive = id => {
        const config = layerConfig(id);
        const rank = marker => Number((marker.options.icon.options.html.match(/>(\d+)</) || [])[1]);
        const items = layers[id].getLayers()
            .sort((a, b) => rank(a) - rank(b))
            // Each school next to its own marker from the map
            .map(marker => "<li>" + marker.options.icon.options.html +
                "<span>" + escapeText(marker.feature.properties.school_name) + "</span></li>")
            .join("");
        return '<div class="stat wide" style="border-left-color:#000">' +
            '<div class="l"><b>' + config.label + '</b></div><ol class="top-list">' + items + '</ol></div>';
    };

    document.getElementById("stats").innerHTML =
        stat(RISK_SCALE[0].color, count(layers.censusTracts), "<b>Census Tracts</b>") +
        stat("#1e3a8a", count(layers.schools), "<b>Schools</b>") +
        stat(layerConfig("parks").style.color, communityIds.length, "<b>Community Layers</b>") +
        stat(layerConfig("parks").style.color, totalPoints, "<b>Points on the Map</b>") +
        topFive("traditionalSchools") +
        topFive("alternativeSchools");
}

const escapeText = text => String(text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");


// ============================================================================
// 3. BASEMAP BUTTONS
// ============================================================================

// "basemaps" is what createBasemaps() in js/main.js returns.
export function addBasemapButtons(basemaps) {

    const container = document.getElementById("basemaps");

    basemaps.options.forEach(({ id, label }) => {

        const button = document.createElement("button");

        button.type = "button";
        button.textContent = label;

        const refresh = () => {
            const isCurrent = basemaps.current() === id;
            button.classList.toggle("on", isCurrent);
            button.setAttribute("aria-pressed", isCurrent);
        };

        button.addEventListener("click", () => {
            basemaps.show(id);
            container.dispatchEvent(new Event("basemapchange"));
        });

        container.addEventListener("basemapchange", refresh);
        container.appendChild(button);
        refresh();
    });
}


// ============================================================================
// 4. LAYER LIST
// ============================================================================

const descriptionHtml = ({ title, paragraphs }) =>
    '<p class="def-title">' + title + '</p>' +
    paragraphs
        .map(({ heading, text }) => '<p><b>' + heading + ':</b> ' + text + '</p>')
        .join("");

// Adds an "i" button to "line" that opens a description below it.
function addDescription(wrapper, line, description) {

    const button = document.createElement("button");

    button.type = "button";
    button.className = "info";
    button.title = "About this data";
    button.setAttribute("aria-label", "About: " + description.title);
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = INFO_ICON;

    button.addEventListener("click", () => {
        const open = wrapper.classList.toggle("open");
        button.setAttribute("aria-expanded", open);
    });

    line.appendChild(button);
    wrapper.appendChild(createElement("def", descriptionHtml(description)));
}

// The color key for the two 0-1 scores.
function riskKey() {

    const item = (color, label) =>
        '<span><i style="background:' + color + '"></i>' + label + '</span>';

    return createElement("barkey",
        [...RISK_SCALE].reverse().map(step => item(step.color, step.label)).join("") +
        item(TOP_TRACTS.color, TOP_TRACTS.label)
    );
}

export function addLayerList(map, layers) {

    const list = document.getElementById("layers");

    // Lets the neighborhood labels move out of the way (js/labels.js)
    const announceChange = () => map.fire("layerschange");

    const setLayer = (id, on) =>
        on ? layers[id].addTo(map) : map.removeLayer(layers[id]);

    // The switch, symbol, name and count that start every row
    function rowLine(symbol, label, sub, total, checked) {

        const line = createElement("lline",
            '<label class="layer">' +
            '<input type="checkbox"' + (checked ? " checked" : "") + '>' +
            '<span class="tog"></span>' + symbol +
            '<span class="t">' + label + (sub ? '<small>' + sub + '</small>' : '') + '</span>' +
            '<span class="c">' + total.toLocaleString() + '</span>' +
            '</label>'
        );

        return { line, checkbox: line.querySelector("input") };
    }

    // ---- One layer ---------------------------------------------------------

    function layerRow(config) {

        const wrapper = createElement("lrow", "");
        const { line, checkbox } = rowLine(
            swatch(config),
            config.label,
            config.sub,
            count(layers[config.id]),
            config.visible
        );

        // Boundaries are not things to count
        if (config.type === "outline") {
            line.querySelector(".c").remove();
        }

        wrapper.appendChild(line);

        if (config.description) {
            addDescription(wrapper, line, DESCRIPTIONS[config.description]);
        }

        checkbox.addEventListener("change", () => {
            setLayer(config.id, checkbox.checked);
            announceChange();
        });

        return { wrapper, checkbox };
    }

    // ---- A group: one switch for all, with its layers folded away ----------

    function groupRow(group) {

        const members = groupLayers(group);
        const rows = members.map(layerRow);

        const wrapper = createElement("lrow", "");
        const { line, checkbox } = rowLine(
            swatch(members[0]),
            GROUPS[group],
            members.length + " layers",
            members.reduce((total, config) => total + count(layers[config.id]), 0),
            false
        );

        const children = createElement("children", "");
        children.hidden = true;
        rows.forEach(row => children.appendChild(row.wrapper));

        const expand = document.createElement("button");
        expand.type = "button";
        expand.className = "expand";
        expand.setAttribute("aria-label", "Show the layers in " + GROUPS[group]);
        expand.setAttribute("aria-expanded", "false");
        expand.innerHTML =
            '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

        expand.addEventListener("click", () => {
            children.hidden = !children.hidden;
            expand.setAttribute("aria-expanded", !children.hidden);
        });

        // Group switch: on = all on, half = some on
        const refresh = () => {
            const on = rows.filter(row => row.checkbox.checked).length;
            checkbox.checked = on === rows.length;
            checkbox.indeterminate = on > 0 && on < rows.length;
        };

        checkbox.addEventListener("change", () => {
            rows.forEach((row, index) => {
                row.checkbox.checked = checkbox.checked;
                setLayer(members[index].id, checkbox.checked);
            });
            announceChange();
        });

        rows.forEach(row => row.checkbox.addEventListener("change", refresh));

        line.appendChild(expand);
        wrapper.append(line, children);

        return wrapper;
    }

    // ---- The whole list ----------------------------------------------------

    list.innerHTML = "";

    LAYER_LIST.forEach(section => {

        const heading = createElement("lrow", "");
        const line = createElement("lline", '<h3 class="subhead">' + section.title + '</h3>');

        heading.appendChild(line);

        if (section.description) {
            addDescription(heading, line, DESCRIPTIONS[section.description]);
        }

        list.appendChild(heading);

        (section.items || section.community).forEach(item =>
            list.appendChild(
                item.group ? groupRow(item.group) : layerRow(layerConfig(item)).wrapper
            )
        );

        if (section.riskKey) {
            list.appendChild(riskKey());
        }
    });
}


// ============================================================================
// 5. LEGEND ON THE MAP
// Lists only the layers that are switched on. Click its title to fold it.
// ============================================================================

export function addLegend(map, layers) {

    const control = L.control({ position: "bottomright" });

    control.onAdd = () => {

        const box = L.DomUtil.create("details", "map-legend");

        // Starts folded on phones, where it would cover most of the map
        box.open = window.innerWidth > 600;
        box.innerHTML = "<summary>Legend</summary><div></div>";

        L.DomEvent.disableClickPropagation(box);
        L.DomEvent.disableScrollPropagation(box);

        return box;
    };

    control.addTo(map);

    const body = control.getContainer().querySelector("div");

    // In the same order as the layer list
    const ids = LAYER_LIST
        .flatMap(section => section.items || section.community)
        .flatMap(item =>
            item.group ? groupLayers(item.group).map(config => config.id) : [item]);

    function update() {

        const visible = ids.map(layerConfig).filter(({ id }) => map.hasLayer(layers[id]));

        const usesRiskColors = visible.some(config =>
            config.type === "riskPolygons" || config.type === "riskPoints");

        body.innerHTML = visible
            .map(config => '<div class="legend-row">' + swatch(config) + config.label + '</div>')
            .join("") || '<div class="hint">No layers are on</div>';

        if (usesRiskColors) {
            body.prepend(riskKey());
            body.prepend(createElement("legend-caption", "SVI and SRI score"));
        }
    }

    map.on("layerschange", update);
    update();
}


// ============================================================================
// 6. SOURCES
// ============================================================================

export function addSources() {

    document.getElementById("sources").innerHTML = SOURCES
        .map(({ text, url }) =>
            '<li>' + text + ' <a href="' + url + '" target="_blank" rel="noopener">Website</a></li>')
        .join("");
}


// ============================================================================
// 7. SMALL SCREENS
// On a phone the sidebar covers the map and this button opens and closes it.
// ============================================================================

export function addPanelButton(map) {

    const button = document.getElementById("toggleSide");

    function setPanel(open) {
        document.body.classList.toggle("panel-open", open);
        button.textContent = open ? "✕ Show map" : "☰ Layers";
        button.setAttribute("aria-expanded", open);
    }

    button.addEventListener("click", () =>
        setPanel(!document.body.classList.contains("panel-open")));

    // Keeps the map filling its space when the window changes size
    window.addEventListener("resize", () => map.invalidateSize());

    return { close: () => setPanel(false) };
}
