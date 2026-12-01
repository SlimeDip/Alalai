// Typical cost range (PHP) per item and damage level for the auto-calculated estimate.
// Keep in sync with MANUAL_AUTO_COSTS in the backend services/manualAssessment.js.
export const AUTO_COST_TABLE = {
  roof: { minor: [3000, 10000], major: [15000, 50000], destroyed: [50000, 150000] },
  walls: { minor: [2000, 8000], major: [10000, 40000], destroyed: [40000, 120000] },
  flood: { minor: [2000, 6000], major: [8000, 25000], destroyed: [25000, 80000] },
  agri: { minor: [3000, 10000], major: [10000, 40000], destroyed: [40000, 150000] },
  store: { minor: [3000, 10000], major: [10000, 50000], destroyed: [50000, 200000] },
  medical: { minor: [1000, 5000], major: [5000, 20000], destroyed: [20000, 60000] }
};

