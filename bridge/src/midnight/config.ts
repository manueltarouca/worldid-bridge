// SPDX-License-Identifier: Apache-2.0
// Licensed under the Apache License, Version 2.0 (the "License");
// You may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
//
// Adapted/vendored from midnightntwrk/example-counter (Apache-2.0).
// Only the Config interface + Preview profile are kept; Standalone/Preprod and
// the Counter-specific contractConfig were dropped.

import path from "node:path";
import { fileURLToPath } from "node:url";
// Standardized network-id specifier: the standalone package is used EVERYWHERE
// in this repo (contract package, real-bootstrap.ts, deploy.ts) so a single
// hoisted physical copy backs every setNetworkId/getNetworkId call.
import { setNetworkId } from "@midnight-ntwrk/midnight-js-network-id";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export interface Config {
  readonly logDir: string;
  readonly indexer: string;
  readonly indexerWS: string;
  readonly node: string;
  readonly proofServer: string;
}

export class PreviewConfig implements Config {
  // Logs live under bridge/logs (currentDir is bridge/src/midnight).
  logDir = path.resolve(
    currentDir,
    "..",
    "..",
    "logs",
    "preview",
    `${new Date().toISOString()}.log`,
  );
  indexer = "https://indexer.preview.midnight.network/api/v3/graphql";
  indexerWS = "wss://indexer.preview.midnight.network/api/v3/graphql/ws";
  node = "https://rpc.preview.midnight.network";
  proofServer = process.env.PROOF_SERVER ?? "http://127.0.0.1:6300";
  constructor() {
    setNetworkId("preview");
  }
}
