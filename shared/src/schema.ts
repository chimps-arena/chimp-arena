/**
 * Colyseus room state schema - lives here, not duplicated in server/ and a
 * client, because encoder (server) and decoder (client) MUST share the
 * exact same schema definition for the wire format to decode correctly
 * (see @colyseus/schema's own README on this point). Importing the same
 * class on both sides makes that a guarantee, not a convention to remember.
 */
import { schema, t } from "@colyseus/schema";

export const Player = schema(
  {
    x: t.number().default(0),
    z: t.number().default(0),
  },
  "Player",
);

export const MiningRoomState = schema(
  {
    players: t.map(Player),
  },
  "MiningRoomState",
);
