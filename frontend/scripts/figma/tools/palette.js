// Paper and ink names for the Figma variables. Families and steps come from the designer's swatch
// frame in Figma ("Frame 8"); single names follow the Studio's SWATCHES in model.ts where they exist.
module.exports = {
  families: {
    Olive: { 700: '#5d6232', 500: '#7a8146', 400: '#878e55', 200: '#b1b482' },
    Plum: { 700: '#472732', 500: '#5c3542', 400: '#6a414e', 200: '#9b7b7e' },
    Umber: { 700: '#201711', 500: '#2c1f16', 400: '#39281d', 200: '#685446' },
    Wine: { 700: '#54222d', 500: '#6e2c3a', 400: '#7e3948', 200: '#b77d89' },
    Indigo: { 700: '#28273e', 500: '#37374e', 400: '#4a4961', 200: '#707087' },
  },
  named: {
    Vellum: '#dfe9ee', Parchment: '#efe5cf', Bone: '#f4efe4', Cream: '#efe6bf', Straw: '#e9d9a6', Linen: '#d2cab6', Stone: '#d9d2c3',
    Blush: '#e3bfae', Shell: '#e8c4b0', Salmon: '#e59a7c', Kraft: '#b8955f', Tan: '#a98c60',
    Gilt: '#c2a861', Brass: '#b9a05b', Bronze: '#967a39', Ochre: '#8e7a45',
    Vermilion: '#c8502c', Brick: '#b5472c', Rust: '#b4512b', Walnut: '#643d1c', Cordovan: '#5a2a22', Sepia: '#2a1d16', Charcoal: '#1f1d1b',
    Mulberry: '#673745', Oxblood: '#4a2230',
    Sage: '#a9b38a', Celadon: '#8dba72', Lichen: '#8c8c54', Chartreuse: '#a3a948', 'Script olive': '#757541', Moss: '#5b6330', Fern: '#6a6723', 'Olive drab': '#5d5a1f', Loam: '#5a5626', Loden: '#3f4a24', Forest: '#2b311b',
    Bookcloth: '#5e9e7a', Teal: '#2f5d5a', Spruce: '#2f4a3a', Slate: '#1e272f',
    Navy: '#2b3a63', Denim: '#22304d', Midnight: '#1d2433',
    // Bindery leathers and Commonplace papers (components/commonplace/kit.ts names them lace, kraft, loden, rust, ochre, gilt)
    Calf: '#4b3324', Saddle: '#5a3e2b', Morocco: '#5f4130',
    Lace: '#ece3cf', 'Pasted kraft': '#b08a55', 'Old gold': '#9a7a3a', 'Gold leaf': '#c9a75e', Madder: '#a9502d', 'Cloth loden': '#3a4122',
  },
};
