import * as THREE from "three";

/**
 * Creates a MeshStandardMaterial with simplified PS1-era rendering:
 * - Flat elevation color ramp
 * - Fog-of-war as black void (unexplored = darkness)
 * - Sentiment color as subtle tinting
 * - Organic fog boundary noise
 */
export function createTerrainMaterial(
  fogMap: THREE.DataTexture,
  sentimentMap: THREE.DataTexture,
  slopeMap: THREE.DataTexture,
  terrainScale: [number, number]
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: "#556655",
    roughness: 0.95,
    metalness: 0.0,
    side: THREE.DoubleSide,
    flatShading: true,
    transparent: true,
    depthWrite: true,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFogMap = { value: fogMap };
    shader.uniforms.uFogMapPrev = { value: fogMap };
    shader.uniforms.uFogLerpT = { value: 1.0 };
    shader.uniforms.uSentimentMap = { value: sentimentMap };
    shader.uniforms.uSlopeMap = { value: slopeMap };
    shader.uniforms.uTerrainScale = {
      value: new THREE.Vector2(terrainScale[0], terrainScale[1]),
    };
    shader.uniforms.uTime = { value: 0.0 };

    // Inject varyings into vertex shader
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
       varying vec2 vTerrainUv;
       varying float vHeight;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `#include <uv_vertex>
       // PlaneGeometry UV V-axis runs opposite to our world Z sampling.
       // Flip V so fog/sentiment maps align with the deformed terrain.
       vTerrainUv = vec2(uv.x, 1.0 - uv.y);
       vHeight = position.y / 4.0;`
    );

    // Inject fog/sentiment/elevation into fragment shader
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
       varying vec2 vTerrainUv;
       varying float vHeight;
       uniform sampler2D uFogMap;
       uniform sampler2D uFogMapPrev;
       uniform float uFogLerpT;
       uniform sampler2D uSentimentMap;
       uniform sampler2D uSlopeMap;
       uniform vec2 uTerrainScale;
       uniform float uTime;

       float hash21(vec2 p) {
         p = fract(p * vec2(123.34, 456.21));
         p += dot(p, p + 45.32);
         return fract(p.x * p.y);
       }

       float noise2d(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         float a = hash21(i);
         float b = hash21(i + vec2(1.0, 0.0));
         float c = hash21(i + vec2(0.0, 1.0));
         float d = hash21(i + vec2(1.0, 1.0));
         return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
       }

       // Vibrant fantasy video-game palette
       vec3 elevationColor(float h) {
         vec3 water = vec3(0.15, 0.35, 0.55); // deep water
         vec3 beach = vec3(0.85, 0.75, 0.55); // sand
         vec3 low  = vec3(0.15, 0.45, 0.25);  // lush green
         vec3 mid  = vec3(0.35, 0.65, 0.25);  // bright green
         vec3 high = vec3(0.60, 0.48, 0.30);  // stylized dirt/rock
         vec3 peak = vec3(0.85, 0.85, 0.90);  // snow peak

         if (h < 0.03) return water;
         if (h < 0.08) return mix(water, beach, smoothstep(0.03, 0.08, h));
         if (h < 0.15) return mix(beach, low, smoothstep(0.08, 0.15, h));
         if (h < 0.4)  return mix(low, mid, smoothstep(0.15, 0.4, h));
         if (h < 0.7)  return mix(mid, high, smoothstep(0.4, 0.7, h));
         return mix(high, peak, smoothstep(0.7, 0.95, h));
       }`
    );

    // Replace the diffuse color
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
       vec4 sentimentColor = texture2D(uSentimentMap, vTerrainUv);
       vec4 slopeData = texture2D(uSlopeMap, vTerrainUv);
       
       // Elevation-based terrain color
       float h = clamp(vHeight, 0.0, 1.0);
       vec3 elevColor = elevationColor(h);
       
       // Blend sentiment subtly
       vec3 revealedColor = mix(elevColor, sentimentColor.rgb, 0.2);

       // Topographic map contour lines
       float contourInterval = 25.0; // Number of contour lines
       float contourThickness = 0.03;
       float contour = fract(vHeight * contourInterval);
       float isContour = smoothstep(contourThickness, 0.0, contour) + smoothstep(1.0 - contourThickness, 1.0, contour);
       
       // Thicken contours on steep slopes using slopeMap's magnitude (stored in B channel)
       float slopeMag = slopeData.b;
       isContour *= mix(0.5, 1.0, slopeMag);
       
       revealedColor = mix(revealedColor, vec3(0.05, 0.05, 0.05), isContour * 0.35);

       // Maplines / Grid overlay based on UVs
       float gridInterval = 32.0;
       vec2 grid = fract(vTerrainUv * gridInterval);
       float isGrid = smoothstep(0.02, 0.0, grid.x) + smoothstep(0.02, 0.0, grid.y);
       revealedColor = mix(revealedColor, vec3(0.0, 0.0, 0.0), isGrid * 0.15);

       diffuseColor = vec4(revealedColor, opacity);`
    );

    // Apply fog mask at the end
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>

       float fogCurr = texture2D(uFogMap, vTerrainUv).r;
       float fogPrev = texture2D(uFogMapPrev, vTerrainUv).r;
       float exploration = mix(fogPrev, fogCurr, uFogLerpT);

       // Organic fog boundary noise (slowed down for a smoother fantasy feel)
       float fogNoise = noise2d(vTerrainUv * 4.0 + uTime * 0.04) * 0.15;
       fogNoise += noise2d(vTerrainUv * 8.0 + uTime * 0.06) * 0.05;
       float fogEdge = smoothstep(0.05, 0.5, exploration + fogNoise);

       // Terrain emerges from black void
       gl_FragColor.rgb *= fogEdge;
       gl_FragColor.a *= fogEdge;`
    );

    material.userData.shader = shader;
  };

  return material;
}

/** Update the time uniform for animated fog */
export function updateTerrainMaterialTime(
  material: THREE.MeshStandardMaterial,
  time: number
) {
  const shader = material.userData.shader;
  if (shader) {
    shader.uniforms.uTime.value = time;
  }
}

/** Update the fog map DataTexture */
export function updateFogMap(
  material: THREE.MeshStandardMaterial,
  fogMap: THREE.DataTexture
) {
  const shader = material.userData.shader;
  if (shader) {
    shader.uniforms.uFogMap.value = fogMap;
  }
}

/** Update fog lerp uniforms for GPU-side interpolation */
export function updateFogLerp(
  material: THREE.MeshStandardMaterial,
  prevMap: THREE.DataTexture,
  currentMap: THREE.DataTexture,
  t: number
) {
  const shader = material.userData.shader;
  if (shader) {
    shader.uniforms.uFogMapPrev.value = prevMap;
    shader.uniforms.uFogMap.value = currentMap;
    shader.uniforms.uFogLerpT.value = t;
  }
}

/** Update the sentiment map DataTexture */
export function updateSentimentMap(
  material: THREE.MeshStandardMaterial,
  sentimentMap: THREE.DataTexture
) {
  const shader = material.userData.shader;
  if (shader) {
    shader.uniforms.uSentimentMap.value = sentimentMap;
  }
}

/** Update the slope map DataTexture */
export function updateSlopeMap(
  material: THREE.MeshStandardMaterial,
  slopeMap: THREE.DataTexture
) {
  const shader = material.userData.shader;
  if (shader) {
    shader.uniforms.uSlopeMap.value = slopeMap;
  }
}

/** Update the terrain scale uniform (when bounds change) */
export function updateTerrainScale(
  material: THREE.MeshStandardMaterial,
  scale: [number, number]
) {
  const shader = material.userData.shader;
  if (shader) {
    shader.uniforms.uTerrainScale.value.set(scale[0], scale[1]);
  }
}
