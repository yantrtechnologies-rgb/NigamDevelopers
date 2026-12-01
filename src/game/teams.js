// Teams and batters the player can choose in Super Over. All teams and names are made up.
// players: [name, shirt number, role]; the roles are described in ROLES.
export const TEAMS = [
  { id: "sambalpur", name: "Sambalpur Strikers", short: "SBP", top: "#c6de62", trim: "#173e2b", helmet: "#143626", players: [["R. Meher", 7, "power"], ["A. Pradhan", 18, "anchor"], ["S. Naik", 45, "allround"]] },
  { id: "cuttack", name: "Cuttack Chargers", short: "CTC", top: "#a8243a", trim: "#f2c14e", helmet: "#560d1b", players: [["D. Behera", 9, "power"], ["P. Mohanty", 23, "anchor"], ["K. Sahu", 31, "allround"]] },
  { id: "puri", name: "Puri Waves", short: "PUR", top: "#2f6fc0", trim: "#f4f6f1", helmet: "#15366a", players: [["J. Swain", 11, "power"], ["B. Rath", 4, "anchor"], ["M. Das", 77, "allround"]] },
  { id: "rourkela", name: "Rourkela Steel", short: "RKL", top: "#e07a2a", trim: "#1f2933", helmet: "#7a3a0e", players: [["T. Ekka", 10, "power"], ["N. Patel", 27, "anchor"], ["V. Kumar", 63, "allround"]] },
  { id: "bhubaneswar", name: "Bhubaneswar Kings", short: "BBS", top: "#7446b3", trim: "#f2c14e", helmet: "#3b2063", players: [["H. Jena", 33, "power"], ["G. Mishra", 5, "anchor"], ["L. Nayak", 19, "allround"]] },
];

// window: how forgiving the timing is (1 is normal). The outcome changes live in CricketGame.jsx.
export const ROLES = {
  power: { label: "Power hitter", blurb: "More sixes, tighter timing", window: 0.85 },
  anchor: { label: "Anchor", blurb: "Easier timing, rarely caught", window: 1.2 },
  allround: { label: "All-rounder", blurb: "Balanced", window: 1 },
};
