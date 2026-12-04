/** Spanish copy for the text the server sends in English. Unknown text passes through. */
const TEXT: Record<string, string> = {
  "Public Match": "Sala pública",
  "Private Match": "Sala privada",
  "3rd Place": "Tercer lugar",
  "Invalid username. Use 1-7 alphanumeric characters.": "Usa de 1 a 7 letras o números.",
  "Already in a room or tournament": "Ya estás en una sala o torneo.",
  "Already in a room": "Ya estás en una sala.",
  "Verified wallet required for ranked": "Necesitas una wallet verificada para jugar clasificada.",
  "Room not found": "No encontramos esa sala.",
  "Room is full or already started": "La sala está llena o ya empezó.",
  "Invalid join code": "Ese código no es válido.",
  "Tournament is full": "El torneo está lleno.",
  "No room found with that code": "No hay ninguna sala con ese código.",
  "Cannot start tournament": "No se puede iniciar el torneo.",
  "No tournament found with that code": "No hay ningún torneo con ese código.",
  "Too many requests": "Demasiados intentos. Espera un momento.",
};

export const serverText = (s: string): string => TEXT[s] ?? s;
