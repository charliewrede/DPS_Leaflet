// ============================================================================
// ADDRESS SEARCH
//
// The search box in the sidebar. As the user types, suggestions are fetched
// from the Geoapify geocoding service. Clicking a suggestion drops a pin
// and zooms the map to it. Settings are in SEARCH in js/config.js.
//
// CONTENTS
//   1. Helpers ............. statusHtml()
//   2. The search box ...... addAddressSearch()
//        a. asking Geoapify for suggestions
//        b. listing the suggestions
//        c. jumping to the chosen address
//        d. the box itself
// ============================================================================

import { SEARCH, POPUP_PANE } from "./config.js";
import { cardHtml, escapeHtml } from "./popups.js";


// ============================================================================
// 1. HELPERS
// ============================================================================

// A grey message line inside the suggestions list.
const statusHtml = message =>
    '<div class="address-search-status">' + message + '</div>';


// ============================================================================
// 2. THE SEARCH BOX
// ============================================================================

//   container  the sidebar element to put the box in
//   onSelect   called when an address has been chosen
export function addAddressSearch(map, container, onSelect) {

    const searchBounds = L.latLngBounds(SEARCH.bounds);

    let resultMarker = null;     // the pin for the chosen address
    let typingTimer = null;      // waits for the user to stop typing
    let activeRequest = null;    // lets an out-of-date request be cancelled

    // ---- a. Asking Geoapify for suggestions --------------------------------

    function search(searchText, resultsContainer, input) {

        // Cancel the previous request if the user kept typing
        if (activeRequest) {
            activeRequest.abort();
        }

        activeRequest = new AbortController();

        resultsContainer.innerHTML = statusHtml("Searching...");
        resultsContainer.style.display = "block";

        const url =
            "https://api.geoapify.com/v1/geocode/autocomplete" +
            "?text=" + encodeURIComponent(searchText) +
            "&format=json" +
            "&limit=" + SEARCH.maxResults +
            "&filter=" + encodeURIComponent(SEARCH.filter) +
            "&bias=" + encodeURIComponent(SEARCH.bias) +
            "&lang=en" +
            "&apiKey=" + encodeURIComponent(SEARCH.apiKey);

        fetch(url, { signal: activeRequest.signal })
            .then(response => {

                if (!response.ok) {
                    throw new Error("Geoapify request failed.");
                }

                return response.json();
            })
            .then(data => {
                showResults(data.results || [], resultsContainer, input);
            })
            .catch(error => {

                // A cancelled request is expected, not an error
                if (error.name === "AbortError") {
                    return;
                }

                console.error("Address search error:", error);

                resultsContainer.innerHTML =
                    statusHtml("Unable to load address results.");
            });
    }

    // ---- b. Listing the suggestions ----------------------------------------

    function showResults(results, resultsContainer, input) {

        resultsContainer.innerHTML = "";

        if (results.length === 0) {
            resultsContainer.innerHTML = statusHtml("No nearby addresses found.");
            resultsContainer.style.display = "block";
            return;
        }

        results.forEach(result => {

            const latitude = Number(result.lat);
            const longitude = Number(result.lon);

            // Skip suggestions without usable coordinates
            if (isNaN(latitude) || isNaN(longitude)) {
                return;
            }

            const item = L.DomUtil.create(
                "div",
                "address-search-result",
                resultsContainer
            );

            item.textContent = result.formatted;

            item.addEventListener("click", function () {
                selectResult(result, latitude, longitude, input, resultsContainer);
            });
        });

        resultsContainer.style.display = "block";
    }

    // ---- c. Jumping to the chosen address ----------------------------------

    function selectResult(result, latitude, longitude, input, resultsContainer) {

        const location = L.latLng(latitude, longitude);

        if (!searchBounds.contains(location)) {
            alert(SEARCH.outsideBoundsMessage);
            return;
        }

        input.value = result.formatted;
        resultsContainer.style.display = "none";

        // Only one search pin at a time
        if (resultMarker) {
            map.removeLayer(resultMarker);
        }

        resultMarker = L.marker(location, {
            pane: "pointPane",
            icon: L.divIcon({
                className: "",
                html: '<div class="pin"></div>',
                iconSize: [18, 18],
                iconAnchor: [9, 20],
                popupAnchor: [0, -20]
            })
        })
            .addTo(map)
            .bindPopup(
                cardHtml("Search result", "#0f172a", escapeHtml(result.formatted)),

                // Same top pane as every other popup, so it sits above
                // all map layers instead of behind them
                { pane: POPUP_PANE }
            );

        // Remove the pin as soon as its popup closes, which happens when
        // the user clicks anywhere else on the map or opens another popup
        resultMarker.on("popupclose", function () {

            map.removeLayer(this);

            if (resultMarker === this) {
                resultMarker = null;
            }
        });

        onSelect();

        map.setView(location, SEARCH.resultZoom);

        // Open the popup after the map has moved, so the move cannot
        // close it again straight away
        resultMarker.openPopup();
    }

    // ---- d. The box itself -------------------------------------------------

    container.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true">' +
        '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

    const input = L.DomUtil.create("input", "address-search-input", container);

    input.type = "text";
    input.placeholder = SEARCH.placeholder;
    input.autocomplete = "off";
    input.setAttribute("aria-label", "Search for an address");

    const resultsContainer = L.DomUtil.create("div", "address-search-results", container);

    // Search shortly after the user stops typing (3+ characters)
    input.addEventListener("input", function () {

        const searchText = input.value.trim();

        clearTimeout(typingTimer);

        if (searchText.length < 3) {
            resultsContainer.innerHTML = "";
            resultsContainer.style.display = "none";
            return;
        }

        typingTimer = setTimeout(function () {
            search(searchText, resultsContainer, input);
        }, SEARCH.typingDelay);
    });

    // Hide the suggestions when clicking anywhere else
    document.addEventListener("click", function (event) {
        if (!container.contains(event.target)) {
            resultsContainer.style.display = "none";
        }
    });
}
