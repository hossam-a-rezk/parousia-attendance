"use client";
import { createContext, useContext } from "react";
import type { Profile } from "@/lib/db";
export const MeCtx = createContext<Profile>(null as unknown as Profile);
export const useMe = () => useContext(MeCtx);
