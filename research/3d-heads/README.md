# Generated 3D heads

Research snapshot for December 20, 2026. The CLI produces static GLBs for the optional `AvatarRef.headModelUrl` on pre-generated presets.

## Recommendation

**Primary · Tripo H3.1 on fal** at **$0.30 per textured head**. Tripo's H3.1 model page quoted **about 120 seconds with textures**. Treat that as a planning number from the upstream model, with fal queue and transfer time additional. A public H3.1 example starts from a cartoon head-and-shoulders illustration. The example uses 4K PBR, so our standard texture settings still need a likeness check. The fal endpoint exposes image-aligned orientation and textures. The CLI requests a 20,000-face triangle mesh, the floor Tripo recommends for H-series, then reduces it locally. [fal API and pricing](https://fal.ai/models/tripo3d/h3.1/image-to-3d/api) · [Tripo H3.1 timing](https://developers-staging.tripo3d.ai/en/models/v3-1) · [Cartoon portrait example](https://studio.tripo3d.ai/3d-model/create-a-3d-character-bust-from-the-attached-2d-illustration-the-refe-f92f5aa9-a422-4cb2-8c02-9724b76323e3) · [Tripo face-count guidance](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard)

**Backup · Idol Max on fal** at **$0.20 per textured head** and **about 50 seconds** according to fal. It repaints the base color from the reference, which makes it a better fallback for preserving eyes, brows and expressions than Turbo's splat projection. It returns a 30,000-triangle GLB with 2K color and normal maps. It uses a different reconstruction model and shares the same key, queue, and outage risk. Try it on an input Tripo mishandles and compare the face from the front and at 45°. [Idol Max model and timing](https://fal.ai/idol-max) · [Idol Max API and pricing](https://fal.ai/models/speridlabs/idol/max/api)

For 12–20 first passes, Tripo costs **$3.60–$6.00**. An Idol Max attempt for each head adds **$2.40–$4.00**. Budget **$6–$10** for one pass on both models and **$12** to allow a few more retries. Evaluate one job per model first. Generate presets before the party and limit batch workers to two on a fresh fal account. Live Idol Max could fit under two minutes with a short queue, though the game server's existing avatar flow targets about 30 seconds. [fal pricing](https://fal.ai/pricing) · [fal queue limits](https://fal.ai/docs/documentation/model-apis/faq)

## Provider comparison

Prices are for one textured job in USD unless stated otherwise. Times are vendor figures or the explicitly identified examples. The examples show how the models handle faces or character shapes. The family portraits still need a side-by-side evaluation.

| Provider and model | Stylized faces and likeness evidence | Textures, formats and polygon control | Node API and limits | Cost and generation time |
| --- | --- | --- | --- | --- |
| **fal · Tripo H3.1** | Published cartoon portrait-to-bust example is the closest match to our input. Image-aligned textures help preserve front-view features. | Textured GLB, optional PBR. FBX for some quad outputs. Target 1k–2M faces, with ≥20k recommended upstream. | SDK upload and queue. New fal accounts get 2 concurrent jobs, rising to 40 with credits. | **$0.30**, ~120 s upstream with textures. [API](https://fal.ai/models/tripo3d/h3.1/image-to-3d/api) · [Example](https://studio.tripo3d.ai/3d-model/create-a-3d-character-bust-from-the-attached-2d-illustration-the-refe-f92f5aa9-a422-4cb2-8c02-9724b76323e3) · [Timing](https://developers-staging.tripo3d.ai/en/models/v3-1) |
| **fal · Idol Max / Turbo** | Gallery shows stylized characters including a minotaur. Max repaints from the reference and Turbo projects from the splat. Family likeness is unmeasured. | 30k triangles with baked color and normals at 2K. GLB and optional USDZ. No API triangle target. | Same fal SDK and limits. | Max **$0.20**, ~50 s. Turbo **$0.10**, ~15–20 s per fal. [Gallery and timing](https://fal.ai/idol-max) · [Max API](https://fal.ai/models/speridlabs/idol/max/api) · [Turbo API](https://fal.ai/models/speridlabs/idol/max/turbo/api) |
| **fal · Hunyuan 3D 3.1 Rapid / Pro** | General asset model. Pro's extra views could improve hair and profile if matching views are available. Single-view cartoon identity is unmeasured. | Textured GLB/OBJ, optional PBR. Rapid has fixed density, Pro targets 40k–1.5M faces. | Same fal SDK and limits. | Rapid **$0.30**, Pro **$0.50**, PBR +$0.20. Fal describes Rapid as faster and gives no comparable numeric timing on the product page. [Endpoints and pricing](https://fal.ai/hunyuan-3d) |
| **fal · TRELLIS.2** | Strong general texture and shape detail. Aggressive reduction can soften small facial features. No head-specific likeness evidence found. | Baked textured GLB, 1K/2K/4K texture sizes, 5k–2M target **vertices**. Local triangle check still required. | Same fal SDK and limits. | **$0.30** at 1024 generation resolution. Hosted queue time unpublished. Microsoft reports 17 s at 1024 on an H100 for local inference. [API](https://fal.ai/models/fal-ai/trellis-2/api) · [fal pricing](https://fal.ai/pricing) · [Upstream timing](https://github.com/microsoft/TRELLIS.2) |
| **Replicate · Hunyuan 3.6 / TRELLIS.2** | Hunyuan 3.6 offers high detail and defaults to very dense meshes. TRELLIS.2 has the same head-specific evidence gap as on fal. | Textured GLB. Hunyuan targets 40k–1.5M faces, optional PBR, default output ~70 MB. TRELLIS.2 exposes mesh decimation and texture size. | JS SDK, prediction and file download. 600 creates/min and 3,000 other calls/min, lower with some account states. | Hunyuan **$0.50** plus $0.20 each for PBR or face count, a few minutes. TRELLIS.2 **~$0.28**, usually within 4 min per Replicate with cold starts varying. [Hunyuan pricing and API](https://replicate.com/tencent/hunyuan-3d-3.6) · [TRELLIS.2](https://replicate.com/fishwowater/trellis2) · [Limits](https://replicate.com/docs/topics/predictions/rate-limits) |
| **Tripo direct · H3.5 / H3.1 / P1** | H3.5 is a newer preview with finer detail and optional upscaling. H3.1 has the most relevant published bust example. P1 targets clean low topology. | Textured GLB, optional PBR. H3.5 supports up to 2M standard or 5M detailed faces. P1 supports 48–20k faces. | REST upload then submit/poll. 10 concurrent H-series jobs and 5 P-series by default. | H3.5 **$0.40**, H3.1 **$0.30**, ~120 s textured per model pages. P1 **$0.50**, no comparable textured timing found. [H3.5](https://developers.tripo3d.ai/en/models/v3-5) · [P-series API](https://developers.tripo3d.ai/en/docs/generation-image-to-model/p) · [Pricing](https://developers.tripo3d.ai/en/pricing) · [Limits](https://developers.tripo3d.ai/en/docs/rate-limits) |
| **Meshy direct · 7.5 / T2.5** | Published stylized bust from 7.1 shows the style family can represent distinctive hair and accessories. T2.5 prioritizes clean geometry and the face still needs inspection. | Textured GLB, FBX, OBJ, STL, USDZ or 3MF. 7.5 remesh targets 100–300k and T2.5 targets 100–30k triangles. | REST v2 accepts a data URI, then poll or use SSE. Pro gives 20 req/s and 10 concurrent tasks. | 7.5 **30 credits** (~$0.60 at full Pro utilization) / **65 s** median. T2.5 **15 credits** (~$0.30) / **45 s**. Pro costs $20/mo for 1,000 credits, so a dedicated 12–20 head batch costs $1.00–$1.67/head before retries. [API](https://docs.meshy.ai/en/api/v2/image-to-3d) · [Example](https://www.meshy.ai/ru/posts/01a1ed9f-9476-7242-8fc9-1f57afab5227) · [Credits](https://docs.meshy.ai/en/api/pricing) · [Pro pricing](https://help.meshy.ai/en/articles/12062933-which-meshy-plan-is-right-for-you-free-vs-pro-vs-premium-vs-ultra) · [Timings](https://docs.meshy.ai/en/api/task-lifecycle) · [Limits](https://docs.meshy.ai/en/api/v2/rate-limits) |
| **Hyper3D · Rodin Gen-2.5** | Can use up to 5 views. Public main examples emphasize detail and surface finish. Face fidelity on our chibi portraits is unknown. | PBR or shaded textures. GLB, FBX, OBJ, STL, USDZ. fal tier and mesh presets can reach 20k triangles on High, then require local reduction. | fal SDK and queue, or multipart/poll/download direct. Direct Business plans report 120–240 req/min. | fal **$0.40** standard, +$0.80 HighPack. Vendor geometry-effort modes span ~4–80 s. End-to-end textured fal timing unpublished. [fal API](https://fal.ai/models/fal-ai/hyper3d/rodin/v2.5/api) · [Direct API](https://hyper3d.ai/features/api) · [Vendor timing](https://pr.boreal.org/article/Hyper3D-Launches-Rodin-Gen-25-Bringing-Sculpt-Level-Detail-and-Production-Control-to-AI-3D-Generation/6a15d11fde81b70002c1c072) |
| **Hi3D · Hitem3D Portrait v2.1** | Dedicated portrait/character model, with an optional multiview path. Worth a likeness trial when access exists. | Textured GLB, OBJ, FBX, STL, USDZ or 3MF. API face range 100k–5M. | Token exchange, multipart submit and poll. Paid starter pack lists 50 concurrent base tasks. | 1536 pro fast **$0.40 textured** at the listed $0.02/credit, 10 geometry + 10 texture credits. There is a 200-credit trial and $40 entry pack after that. No comparable textured latency published. [API](https://docs.hi3d.ai/en/api/api-reference/list/create-task) · [Calculator](https://platform.hitem3d.ai/console/overview) · [Packages](https://platform.hitem3d.ai/console/resource/index) |

**Local or NTNU IDUN.** TRELLIS.2 is the most practical open-weight candidate to revisit. The upstream Linux stack recommends CUDA 12.4 and needs ≥24 GB of VRAM, so the Iris Xe laptop is unsuitable. IDUN's A100 and H100 nodes can run it if there is approved access, a suitable GPU allocation, and time to install the CUDA extensions and weights. Hunyuan3D 2.1 reports 29 GB for shape and texture together and carries separate territorial license terms to check before deployment. Cluster access, dependency setup, queueing and desktop export validation make hosted jobs the faster route for Dec 23. [TRELLIS.2 setup](https://github.com/microsoft/TRELLIS.2) · [Hunyuan 2.1 requirements](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1) · [Hunyuan license](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1/blob/main/LICENSE) · [IDUN access](https://www.hpc.ntnu.no/) · [IDUN GPUs](https://www.hpc.ntnu.no/idun/documentation/running-jobs/)

## Run the CLI

1. Sign in or create a personal fal account through the [fal quickstart](https://fal.ai/docs/documentation/quickstart).
2. Open the [billing dashboard](https://fal.ai/dashboard/billing), select **Add Credits**, enter **$12** for the full batch with retry headroom, and complete checkout. **$1** is enough for the first two model trials. [Prepaid billing guide](https://fal.ai/learn/tools/how-to-generate-ai-images-with-an-api)
3. Open [API Keys](https://fal.ai/dashboard/keys), click **Create Key**, name it `christmas-heads`, choose the **API** permission preset, and copy the key when shown. Put `FAL_KEY=<copied value>` in the gitignored root `.env` or export it in the shell. Both CLI providers use this key. [Authentication guide](https://fal.ai/docs/documentation/setting-up/authentication)

From the repo root:

```bash
npm ci
npm ci --prefix research/3d-heads
npx tsx --env-file=.env research/3d-heads/generate-head.ts portrait.png head.glb --raw-out source.glb
npx tsx --env-file=.env research/3d-heads/generate-head.ts portrait.png idol.glb --provider idol
```

Use a clean front-facing cartoon head with a visible neck, level eyes and little or no clothing below the neck. The CLI sends that image to fal and requests a one-hour input CDN expiry and a one-day output expiry. Upload images only with the subject's consent. CDN links are accessible to anyone with the URL while active. [fal CDN](https://fal.ai/docs/documentation/model-apis/fal-cdn)

`--dry-run` uses a local GLB and runs the same geometry and texture pipeline. This can be run with no API key:

```bash
curl -fL https://static.poly.pizza/0716bf8e-1894-4a90-8d10-34868975a239.glb -o /tmp/ghost-skull.glb
npx tsx research/3d-heads/generate-head.ts /tmp/ghost-skull.glb /tmp/ghost-head.glb --dry-run --crop 0
npm run typecheck
npm run typecheck --prefix research/3d-heads
```

Use `--raw-out` on live jobs to keep the provider GLB before post-processing. Re-run that file with `--dry-run` to adjust without another charge. `--crop 0.30` cuts 30% up from the lowest point, `--crop 0` keeps the whole mesh, and the default `--crop auto` looks for a narrow neck above broader shoulders. The default assumes an upright model facing +Z after provider alignment. `--yaw=-90` turns a head facing +X to +Z, and `--yaw=180` turns one facing −Z to +Z. Review both crop and orientation in a viewer.

The output is rejected if it exceeds 15,000 triangles, 2,000,000 bytes or 1024 px in either texture dimension. The CLI checks a GLB round-trip with Y bounds of 0 to 1. Crops use the neck cross-section for the X/Z pivot. Uncropped heads use the X/Z bounds center. Textures are JPEG for opaque images and WebP when the source image has an alpha channel. Draco and Meshopt input meshes are decoded before export, so the output needs neither geometry decoder.

## Evidence and release risks

| Dry-run fixture | Result |
| --- | --- |
| Ghost Skull | 3,144 triangles, 134,744 bytes. Animated input inspected as static base geometry. [Quaternius, CC0 1.0](https://poly.pizza/m/TX8r9WBXpe) |
| Iridescence Suzanne | 11,808 triangles, 249,828 bytes, 1024² WebP. [Khronos model and license](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/IridescenceSuzanne/README.md) |
| Procedural textured bust | Auto crop at 32%, 40,416 → 14,992 triangles, 2048² PNG → 1024² JPEG, 397,420 bytes and 90° yaw correction. Three.js loaded it with the visible nose on +Z. |

The [crop demonstration](screenshots/bust-crop.png) and [CC0 fixture screenshot](screenshots/cc0-heads.png) use Three.js r187 and headless Chromium. Downloaded models were used as temporary fixtures.

- Mock fal upload, queue status, result and GLB download succeeded for both CLI providers. Live submission, actual generation latency and family likeness are pending. No key was available in the checked runtime or supplied dotenv path.
- A single frontal image leaves the sides and back ambiguous. Hair, glasses, jawline and eyes can drift. Auto crop can miss shoulder remnants or clip long hair. The crop leaves the underside open and depends on the character collar to hide the cut.
- Inspect three varied portraits first, including a hairstyle or glasses that creates a thin silhouette. Compare the cartoon image and generated head from +Z and at ±45°, then check the fit on the game rig. Only assign a `headModelUrl` to reviewed heads.
- Twelve worst-case heads add up to 180k triangles and 24 MB of GLBs. Texture decode and draw calls depend on the material count. Check the 12-player lobby and a round on the Iris Xe before enabling the upgrade for Dec 23.
- The post-processor uses static base geometry. It removes animation, skinning and morphs. GPU-instanced or unsupported image formats need conversion upstream. Meshes that fail simplification or exceed the file budget terminate with an error.

## Requests for other workstreams

- **Avatar-gen** · Provide three representative, consented cartoon portraits and attach reviewed GLBs to preset `AvatarRef.headModelUrl` values served from `/presets/`.
- **Character and core** · Verify the neck mount and +Z orientation, pre-load the assets before the first round, and check 12-player FPS and draw calls with the 2D face fallback available.
