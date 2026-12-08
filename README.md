# BrickCanvas

**Fra foto til LEGO-mosaik.** En helt lokal, offline web-app der omdanner billeder til
LEGO-mosaikker med byggeplan og materialeliste.

> Ikke tilknyttet LEGO®. LEGO® er et varemærke tilhørende LEGO Group.

## Kør appen

Dobbeltklik på `index.html` – eller åbn den i din browser. Det er det hele:
ingen installation, ingen server, ingen internetadgang nødvendig.

Alle data (farver, biblioteker) ligger lokalt i mappen.

## Funktioner

- **Batch**: tilføj flere billeder ad gangen (drag & drop eller filvælger)
- **Størrelse**: bredde i studs – højden kan følge proportionerne eller sættes fast
- **Deltype**: 1×1 plate, 1×1 tile eller 1×1 brick
- **Farver**: alle LEGO-farver for den valgte del, med mulighed for at fravælge farver
- **Farve-matching**: perceptuel (CIELAB + CIEDE2000) – der vælges den farve, øjet
  oplever som den nærmeste, ikke bare den matematisk nærmeste RGB-værdi
- **Dithering**: slås til/fra for blødere farveovergange
- **Justeringer**: lysstyrke, kontrast og mætning
- **Baggrund**: fjern automatisk eller en valgt farve – erstattes med tomme studs eller en fast farve
- **Beskæring**: beskær hvert billede individuelt
- **Manuel rettelse**: klik på en stud i forhåndsvisningen for at ændre farven
- **Byggeplan**: oversigt med koordinater (A1, B2 …), opdelt pr. 32×32 baseplate,
  samt trin-for-trin byggesekvens række for række med farvekoder og numre
- **Materialeliste**: antal pr. farve og deltype + antal baseplates
- **Eksport**: PNG (mosaik og plan), PDF (byggeplan) og CSV (materialeliste) – eller
  alt som én samlet ZIP med filer pr. billede
- **Sprog**: dansk og engelsk
- Indstillinger gemmes lokalt i browseren

## Filer i en ZIP-eksport

For hvert billede:

```
billednavn/
├── mosaic.png     mosaikken som billede
├── plan.png       byggeplanen som ét stort billede
├── plan.pdf       detaljeret byggeplan (oversigt, sektioner, trin, materialeliste)
└── parts.csv      materialeliste (category,item,color,hex,quantity)
```

## Teknisk

Ren HTML/CSS/JavaScript – ingen build-proces. Offline-biblioteker i `vendor/`:

- [JSZip](https://stuk.github.io/jszip/) – ZIP-eksport
- [jsPDF](https://github.com/parallax/jsPDF) – PDF-eksport

Farvedata stammer fra `AllColors1x1.json` i det oprindelige projekt og ligger i
`js/palette-data.js` (Plate, Tile og Brick).

```
mosaic-maker/
├── index.html
├── css/styles.css
├── js/
│   ├── palette-data.js    farver pr. deltype
│   ├── i18n.js            dansk/engelsk tekster
│   ├── color.js           sRGB → CIELAB, CIEDE2000
│   ├── mosaic.js          billede → studs, dithering, baggrund, studs-rendering
│   ├── parts.js           materialeliste + CSV
│   ├── plan.js            byggeplan-rendering + PDF
│   ├── export.js          PNG/PDF/CSV/ZIP
│   └── app.js             UI og app-logik
└── vendor/                JSZip, jsPDF
```

## Bemærkninger

- Billedformater: alle formater browseren kan læse (PNG, JPG, WebP, GIF, BMP, AVIF, SVG …).
  HEIC fra iPhone afhænger af browseren – kan den ikke læses, konverteres billedet først
  til JPG/PNG.
- Meget store mosaikker (mange baseplates) giver mange PDF-sider – det er med vilje,
  fordi hver sektion og hver række dokumenteres.
