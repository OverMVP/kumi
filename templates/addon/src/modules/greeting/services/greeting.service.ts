import { Injectable } from "@kumi/core";
import { readMoney, readPlayerLevel, readPlayerName } from "../api/player.api";

export type GreetingStyle = "friendly" | "formal" | "pirate";

export interface Player {
    readonly name: string;
    readonly level: number;
}

const OPENERS: Record<GreetingStyle, string> = {
    friendly: "Hi",
    formal: "Good day",
    pirate: "Ahoy",
};

/** Logic of the greeting feature. Stores call it; it calls the feature's api/ for WoW data. */
@Injectable()
export class GreetingService {
    player(): Player {
        return { name: readPlayerName() ?? "adventurer", level: readPlayerLevel() };
    }

    money(): number {
        return readMoney();
    }

    message(style: GreetingStyle, player: Player, waves: number): string {
        const greeting = OPENERS[style] + ", " + player.name + "!";
        if (waves === 0) return greeting + " Press Wave to say hello back.";
        return greeting + " You waved " + String(waves) + (waves === 1 ? " time." : " times.");
    }
}
