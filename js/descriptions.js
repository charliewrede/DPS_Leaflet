// ============================================================================
// DESCRIPTIONS
//
// The text shown when someone clicks an "i" button in the sidebar, and the
// numbered source list at the bottom of the sidebar.
//
// Each description is a list of { heading, text } paragraphs. <sup>1</sup>
// refers to the first entry of SOURCES, and so on.
//
// js/config.js decides which layer or heading each description belongs to.
// ============================================================================

export const DESCRIPTIONS = {

    svi: {
        title: "Denver Social Vulnerability Index (SVI)",
        paragraphs: [
            {
                heading: "Methods and Data Source",
                text: "The census tract-level Social Vulnerability Index (SVI) follows the area approach developed by the CDC.<sup>1</sup> The SVI quantifies the relative vulnerability of communities using American Community Survey (ACS) variables organized into four thematic domains: socioeconomic status, household characteristics and disability, racial and ethnic minority status and language, and housing type and transportation. ACS variables for the 2020-2024 5-year estimates<sup>2</sup> were used in accordance with CDC’s published percentile-ranking methodology to calculate a Denver-specific SVI."
            },
            {
                heading: "Limitations",
                text: "Because this SVI was calculated exclusively for Denver County census tracts, scores reflect relative vulnerability within Denver and are not directly comparable to CDC’s national or state-level SVI rankings. A tract scoring in the 90th percentile in Denver may not score equivalently in a national ranking. Additionally, ACS 5-year estimates pool data across the full collection period, which may obscure rapid demographic shifts within a given tract. The SVI characterizes area-level conditions and should not be interpreted as a measure of individual-level risk for any resident or student."
            }
        ]
    },

    sri: {
        title: "Denver School Risk Index (SRI)",
        paragraphs: [
            {
                heading: "Methods and Data Source",
                text: "The School Risk Index (SRI) adapts the CDC’s Social Vulnerability Index percentile-ranking methodology to the school level, using publicly available data from the Colorado Department of Education’s (CDE) SchoolView platform.<sup>3</sup> Five school-level variables contribute to the composite score: student-teacher ratio, attendance rate, chronic absenteeism (percentage of students missing 10% or more of enrolled school days), truancy rate (percentage of students with unexcused absences meeting the truancy threshold), and CDE individual school performance rating. Each variable was ranked on a 0-1 percentile scale across any schools serving students in grades 6–12. The five percentile-ranked variables were then averaged with equal weighting."
            },
            {
                heading: "Limitations",
                text: "SRI scores are relative, ranking schools against one another within DPS rather than against a state or national benchmark. Equal weighting across the five variables is a simplifying assumption; it does not imply that each variable contributes equally to student-level risk. SchoolView data reflect a single reporting year and may not capture within-year changes in enrollment, staffing, or attendance patterns."
            }
        ]
    },

    sud: {
        title: "Substance Use Disorder (SUD) Treatment Facilities",
        paragraphs: [
            {
                heading: "Data Source",
                text: "Locations of substance use disorder treatment facilities in Denver County are sourced from the Substance Abuse and Mental Health Services Administration’s (SAMHSA) National Substance Use and Mental Health Services Survey (N-SUMHSS).<sup>4</sup> Facility locations are displayed to illustrate the current landscape of SUD treatment services."
            },
            {
                heading: "Limitations",
                text: "The N-SUMHSS captures facilities known at the time of the survey and may not reflect all providers currently operating in Denver. Facility presence on the map does not indicate capacity and availability."
            }
        ]
    },

    community: {
        title: "Additional Community Layers",
        paragraphs: [
            {
                heading: "Data Source",
                text: "Supplemental map layers, including parks, recreation centers, libraries, and other public resources, are sourced from the City and County of Denver’s open data portal.<sup>5</sup> These layers are provided for context to support community-level planning."
            },
            {
                heading: "Limitations",
                text: "Open data layers reflect information available at the time of access and may not capture recent changes in operating status."
            }
        ]
    }
};

// Numbered in this order, to match the <sup> numbers above.
export const SOURCES = [
    {
        text: "Centers for Disease Control and Prevention / Agency for Toxic Substances and Disease Registry. Social Vulnerability Index.",
        url: "https://www.atsdr.cdc.gov/place-health/php/svi/index.html"
    },
    {
        text: "U.S. Census Bureau. American Community Survey 5-year estimates, 2020–2024.",
        url: "https://www.census.gov/programs-surveys/acs"
    },
    {
        text: "Colorado Department of Education. SchoolView.",
        url: "https://www.cde.state.co.us/schoolview"
    },
    {
        text: "Substance Abuse and Mental Health Services Administration. National Substance Use and Mental Health Services Survey (N-SUMHSS).",
        url: "https://www.samhsa.gov/data/data-we-collect/n-sumhss-national-substance-use-and-mental-health-services-survey"
    },
    {
        text: "City and County of Denver. Open Data Catalog.",
        url: "https://opendata-geospatialdenver.hub.arcgis.com"
    }
];
