// Zones de Dubaï et mapping vers les identifiants internes de chaque enseigne.
// Les identifiants de magasin/entrepôt sont fictifs mais la structure est prête
// pour être remplie avec les vrais identifiants des API Carrefour / Al Maya.

const ZONES = [
  "Dubai Marina",
  "Downtown Dubai",
  "JVC",
  "Business Bay",
  "JLT",
  "Deira",
  "Al Barsha",
  "Mirdif"
];

// Mapping zone -> identifiants spécifiques par enseigne
const ZONE_STORE_MAPPING = {
  "Dubai Marina": {
    carrefour: "CARREFOUR_DUBAI_MARINA",
    almaya: "ALMAYA_DUBAI_MARINA"
  },
  "Downtown Dubai": {
    carrefour: "CARREFOUR_DOWNTOWN",
    almaya: "ALMAYA_DOWNTOWN"
  },
  JVC: {
    carrefour: "CARREFOUR_JVC",
    almaya: "ALMAYA_JVC"
  },
  "Business Bay": {
    carrefour: "CARREFOUR_BUSINESS_BAY",
    almaya: "ALMAYA_BUSINESS_BAY"
  },
  JLT: {
    carrefour: "CARREFOUR_JLT",
    almaya: "ALMAYA_JLT"
  },
  Deira: {
    carrefour: "CARREFOUR_DEIRA",
    almaya: "ALMAYA_DEIRA"
  },
  "Al Barsha": {
    carrefour: "CARREFOUR_AL_BARSHA",
    almaya: "ALMAYA_AL_BARSHA"
  },
  Mirdif: {
    carrefour: "CARREFOUR_MIRDIF",
    almaya: "ALMAYA_MIRDIF"
  }
};

function getZones() {
  return ZONES;
}

function getStoreIdentifiersForZone(zone) {
  return ZONE_STORE_MAPPING[zone] || null;
}

module.exports = {
  ZONES,
  ZONE_STORE_MAPPING,
  getZones,
  getStoreIdentifiersForZone
};

