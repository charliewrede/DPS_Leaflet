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
                text: "The census tract-level Social Vulnerability Index (SVI) follows the area approach developed by the CDC.<sup>1</sup> The SVI quantifies the relative vulnerability of communities using American Community Survey (ACS) variables organized into four thematic domains: socioeconomic status, household characteristics and disability, racial and ethnic minority status and language, and housing type and transportation. ACS variables for the 2020-2024 5-year estimates<sup>2</sup> were used in accordance with CDC’s published percentile-ranking methodology to calculate a Denver-specific SVI. Sixteen variables were each ranked from 0 to 1 across all 176 Denver census tracts, the percentile ranks were combined into the four themes, and the themes were compiled into one overall SVI score for each tract."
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
                text: "The School Risk Index (SRI) adapts the CDC’s Social Vulnerability Index percentile-ranking methodology to the school level, using publicly available 2024–25 data from the Colorado Department of Education’s (CDE) SchoolView platform.<sup>3</sup> School locations come from the City and County of Denver’s Public Schools 2025–2026 layer.<sup>6</sup> Five school-level variables contribute to the composite score: student-teacher ratio, attendance rate, chronic absenteeism (percentage of students missing 10% or more of enrolled school days), truancy rate (percentage of students with unexcused absences meeting the truancy threshold), and CDE individual school performance rating. Each variable was ranked on a 0-1 percentile scale across any schools serving students in grades 6–12. The five percentile-ranked variables were then averaged with equal weighting."
            },
            {
                heading: "Top 5 Schools",
                text: "The five traditional and five alternative schools with the highest SRI scores, excluding online schools, are marked with a white circle showing their rank. The map ranks them automatically from the data, so the lists update when the data is refreshed."
            },
            {
                heading: "How to Use",
                text: "Prioritize schools where the SRI and the surrounding census tracts’ SVI are both elevated, and use the mapped resources nearby to guide validation with the coalition."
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
                text: "Locations of substance use disorder treatment facilities in Denver County are sourced from the Substance Abuse and Mental Health Services Administration’s (SAMHSA) National Substance Use and Mental Health Services Survey (N-SUMHSS), 2024.<sup>4</sup> Facility locations are displayed to illustrate the current landscape of SUD treatment services."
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
                text: "These layers show potential protective factors: existing resources near schools, such as parks, recreation centers,<sup>9</sup> libraries, and after-school programs. The vast majority come from the City and County of Denver’s Open Data Catalog.<sup>5</sup> The amphitheaters layer was built by hand from the location of each free amphitheater."
            },
            {
                heading: "How to Read Them",
                text: "The layers are a resource guide, not a statistical measure of how much a school’s risk is reduced. Of the 26 layers, 10 are resources we believe to be risk reducing, like libraries or mental health after-school programs, and 16 are more subjective, like grocery stores or skate parks, which could be beneficial but depend more on context. A nearby facility is not always protective: weigh its proximity (distance and travel time from the school), eligibility (age fit and youth access), affordability (cost and insurance), availability (after-school and weekend hours, capacity), and fit (language, culture, safety, and trust)."
            },
            {
                heading: "Limitations",
                text: "Open data layers reflect information available at the time of access and may not capture recent changes in operating status."
            }
        ]
    }
};

// Numbered in this order, to match the <sup> numbers above. APA style, as in
// the project's November 2026 presentation to the DFC coalition.
export const SOURCES = [
    {
        text: "Centers for Disease Control and Prevention, Agency for Toxic Substances and Disease Registry. (2024, July 22). <i>Social Vulnerability Index</i>.",
        url: "https://www.atsdr.cdc.gov/place-health/php/svi/index.html"
    },
    {
        text: "U.S. Census Bureau. (2026). <i>2020–2024 American Community Survey 5-year estimates</i> [Data set].",
        url: "https://data.census.gov/"
    },
    {
        text: "Colorado Department of Education. (n.d.). <i>SchoolView: School and district data, Denver County School District 1</i> [Interactive dashboard]. Retrieved July 1, 2026.",
        url: "https://www.cde.state.co.us/schoolview/explore/profile/0880"
    },
    {
        text: "Substance Abuse and Mental Health Services Administration. (n.d.). <i>National Substance Use and Mental Health Services Survey (N-SUMHSS): 2024 data</i> [Data set].",
        url: "https://www.samhsa.gov/data/data-we-collect/n-sumhss-national-substance-use-and-mental-health-services-survey/datafiles/2024"
    },
    {
        text: "City and County of Denver. (n.d.). <i>Open Data Catalog</i> [Geospatial data].",
        url: "https://opendata-geospatialdenver.hub.arcgis.com"
    },
    {
        text: "City and County of Denver. (2020, February 12). <i>Public schools 2025–2026</i> [Geospatial data set]. Retrieved July 27, 2026.",
        url: "https://opendata-geospatialdenver.hub.arcgis.com/datasets/c37c3ecde915424bb3512f2b1476339c_258/explore"
    },
    {
        text: "City and County of Denver. (2012, January 25). <i>County boundary</i> [Geospatial data set]. Retrieved November 3, 2026.",
        url: "https://opendata-geospatialdenver.hub.arcgis.com/datasets/geospatialDenver::county-boundary/about"
    },
    {
        text: "City and County of Denver. (2011, June 30). <i>Statistical neighborhood</i> [Geospatial data set]. Retrieved July 27, 2026.",
        url: "https://opendata-geospatialdenver.hub.arcgis.com/datasets/geospatialDenver::statistical-neighborhood/about"
    },
    {
        text: "City and County of Denver. (2019, October 2). <i>Recreation centers</i> [Geospatial data set]. Retrieved July 27, 2026.",
        url: "https://opendata-geospatialdenver.hub.arcgis.com/datasets/geospatialDenver::recreation-centers/about"
    },
    {
        text: "The Schreiber Research Group. (2026). <i>Data analysis</i> [Internal analysis].",
        url: "https://www.tsrg.org/"
    }
];
