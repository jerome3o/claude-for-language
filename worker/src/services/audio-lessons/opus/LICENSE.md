# opus-decoder.wasm

`opus-decoder.wasm` is the WebAssembly build of libopus's decoder shipped inside the npm package
[`opus-decoder`](https://github.com/eshaz/wasm-audio-decoders/tree/main/src/opus-decoder) **0.7.12**
(Ethan Halsall, MIT licence), taken out of the package's JavaScript unchanged by
`scripts/audio/extract-opus-wasm.mjs` so a Cloudflare Worker can import it as a precompiled module
(Workers may not compile WebAssembly from bytes at run time). SHA-256
`8b67eda2a46e478f65c24c467dae9eac26293efae6484bfe762b9d1086058b4b`.

- opus-decoder: MIT licence, Copyright (c) 2021 Ethan Halsall.
- libopus: BSD 3-clause licence, Copyright (c) 2001–2011 Xiph.Org, Skype Limited, Octasic,
  Jean-Marc Valin, Timothy B. Terriberry, CSIRO, Gregory Maxwell, Mark Borgerding,
  Erik de Castro Lopo (https://opus-codec.org/license/).

Redistribution and use in source and binary forms, with or without modification, are permitted
provided that the following conditions are met: redistributions of source code must retain the
copyright notice, this list of conditions and the following disclaimer; redistributions in binary
form must reproduce the copyright notice, this list of conditions and the following disclaimer in
the documentation and/or other materials provided with the distribution; neither the name of
Internet Society, IETF or IETF Trust, nor the names of specific contributors, may be used to endorse
or promote products derived from this software without specific prior written permission.
THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR
IMPLIED WARRANTIES ARE DISCLAIMED.
