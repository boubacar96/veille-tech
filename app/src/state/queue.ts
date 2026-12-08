import { Queue } from "../lib/sync";
import { storage } from "../storage";

/** One queue of unsent gestures for the whole app, shared by the session and the store. */
export const queue = new Queue(storage);
export const queueReady = queue.load();
