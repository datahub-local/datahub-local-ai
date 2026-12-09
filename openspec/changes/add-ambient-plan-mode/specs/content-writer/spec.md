# content-writer delta

## MODIFIED Requirements

### Requirement: Asset references are placed at draft markers

The article draft SHALL carry one `<!-- asset:<type> -->` marker per requested asset type. The publish step SHALL replace each marker with that asset's reference and alt text. A requested type whose marker is absent from the draft MUST be placed at a default position rather than dropped.

A lead asset SHALL be referenced at the column width, with no width attribute; a section figure SHALL be referenced inline at the site's inline width. A lead whose marker is absent SHALL be placed before the article's first section heading.

Alt text SHALL state what the figure shows, in the post's words, and MUST NOT name the asset or its form: no `svg wide`, no `figure 1` and no type id. A lead's alt SHALL be the article title; a section figure's SHALL be its section heading.

#### Scenario: Marker present
- **WHEN** the draft contains a marker for a requested asset
- **THEN** the published article references the asset at that position with non-empty alt text

#### Scenario: Marker absent
- **WHEN** the draft omits a marker for a requested asset
- **THEN** the asset is referenced at the default position
- **AND** the asset is still committed

#### Scenario: A marker-less lead is placed at the top of the body
- **WHEN** the draft carries no marker for the lead asset
- **THEN** the lead is referenced before the article's first section heading
- **AND** it has no width attribute, so the text column sets its width

#### Scenario: Alt names the figure, not the asset
- **WHEN** a lead and a figure are referenced
- **THEN** the lead's alt is the article title and the figure's is its section heading
- **AND** neither alt carries a type id or a form name
