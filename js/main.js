// ============================================================================
// MAIN
//
// The starting point. This file runs the steps that build the map, in order,
// using the other files in this folder.
//
//   config.js ........ what is on this map (layers, colors, popups)
//   descriptions.js .. the text behind the "i" buttons, and the sources
//   layers.js ........ loads the data and draws the layers
//   popups.js ........ builds popup text
//   labels.js ........ places the neighborhood name labels
//   sidebar.js ....... fills in the sidebar
//   search.js ........ the address search box
//
// STEPS
//   1. Create the map
//   2. Create the panes (drawing order)
//   3. Add the basemaps
//   4. Fill in the parts of the sidebar that do not need data
//   5. Load the data, then build everything that depends on it
// ============================================================================

import { MAP, PANES, LAYERS } from "./config.js";

import { loadLayerData, createLayers, createOutsideMask } from "./layers.js";
import { setUpNeighborhoodLabels } from "./labels.js";
import {
    addStats,
    addBasemapButtons,
    addLayerList,
    addLegend,
    addSources,
    addPanelButton
} from "./sidebar.js";
import { addAddressSearch } from "./search.js";


// ============================================================================
// 1. CREATE THE MAP
// ============================================================================

const map = L.map("map", {
    zoomControl: false,
    maxZoom: MAP.maxZoom
}).setView(MAP.center, MAP.zoom);

L.control.zoom({ position: "topright" }).addTo(map);
L.control.scale({ position: "bottomright", metric: false }).addTo(map);

// Keep popup widths readable, and use the card look from css/styles.css
L.Popup.mergeOptions({
    maxWidth: MAP.popupWidth,
    minWidth: MAP.popupWidth,
    className: "card-popup"
});


// ============================================================================
// 2. CREATE THE PANES
// A higher zIndex is drawn on top of a lower one.
// ============================================================================

PANES.forEach(pane => {

    const element = map.createPane(pane.name);

    element.style.zIndex = pane.zIndex;

    // Lets mouse clicks pass through to whatever is underneath
    if (pane.clickThrough) {
        element.style.pointerEvents = "none";
    }
});


// ============================================================================
// 3. ADD THE BASEMAPS
// ============================================================================

// Each basemap is one or more tile layers (a background, sometimes with
// separate street names on top). Only one basemap is shown at a time.
function createBasemaps() {

    const tiles = {};

    MAP.basemaps.forEach(({ id, layers }) => {
        tiles[id] = layers.map(({ url, ...options }) =>
            L.tileLayer(url, { maxZoom: MAP.maxZoom, ...options }));
    });

    let current = null;

    function show(id) {

        if (current) {
            tiles[current].forEach(layer => map.removeLayer(layer));
        }

        current = id;
        tiles[id].forEach(layer => layer.addTo(map));
    }

    show(MAP.basemaps[0].id);

    return { options: MAP.basemaps, show, current: () => current };
}

const basemaps = createBasemaps();


// ============================================================================
// 4. FILL IN THE PARTS OF THE SIDEBAR THAT DO NOT NEED DATA
// ============================================================================

addBasemapButtons(basemaps);
addSources();

const panel = addPanelButton(map);

// On a phone, choosing an address closes the sidebar to reveal the map
addAddressSearch(map, document.getElementById("search"), panel.close);


// ============================================================================
// 5. LOAD THE DATA, THEN BUILD EVERYTHING THAT DEPENDS ON IT
// ============================================================================

loadLayerData()
    .then(function (data) {

        // Fade everything outside Denver
        createOutsideMask(data.countyBoundary).addTo(map);

        // "layers" holds every layer by id, e.g. layers.schools
        const layers = createLayers(data);

        // ---- Neighborhood labels -------------------------------------------

        const labelledLayer = LAYERS.find(config => config.labelField);

        const updateLabels = setUpNeighborhoodLabels(
            map,
            layers[labelledLayer.id],
            layers,
            labelledLayer.labelField
        );

        // ---- Show the starting layers and zoom to the data -----------------

        LAYERS
            .filter(config => config.visible)
            .forEach(config => layers[config.id].addTo(map));

        const dataBounds = layers[MAP.fitToLayer].getBounds();

        if (dataBounds.isValid()) {
            map.fitBounds(dataBounds);
        }

        setTimeout(updateLabels, 100);

        // ---- Fill in the rest of the sidebar -------------------------------

        addStats(layers);
        addLayerList(map, layers);
        addLegend(map, layers);
    })
    .catch(function (error) {

        console.error("ERROR LOADING MAP DATA:", error);

        document.getElementById("layers").innerHTML =
            '<div class="hint">The map data could not be loaded. Try refreshing the page.</div>';
    });
