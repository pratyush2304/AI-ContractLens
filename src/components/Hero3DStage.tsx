import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

type LensFocusMode = 'overview' | 'inspect' | 'redline';

const MODE_LABELS: Record<LensFocusMode, string> = {
  overview: 'FIG 01. OPTICAL OVERVIEW',
  inspect: 'FIG 02. CLAUSE FOCUS — § 8.2',
  redline: 'FIG 03. BALANCED AMENDMENT',
};

function renderMinimalSheetTexture(
  ctx: CanvasRenderingContext2D,
  sheetTexture: THREE.CanvasTexture,
  mode: LensFocusMode
) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 768, 960);

  // Subtle top header line
  ctx.fillStyle = '#787774';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText('MASTER SERVICES AGREEMENT  —  § 8.2', 68, 96);

  ctx.strokeStyle = '#E6E4DF';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(68, 124);
  ctx.lineTo(700, 124);
  ctx.stroke();

  // Top paragraph abstract typographic lines
  ctx.fillStyle = '#D5D2CC';
  const topWidths = [610, 585, 620, 440];
  topWidths.forEach((w, idx) => {
    ctx.fillRect(68, 175 + idx * 34, w, 10);
  });

  // Focal Clause Block (Middle of Card)
  const focusY = 395;
  if (mode === 'redline') {
    ctx.fillStyle = 'rgba(46, 111, 64, 0.08)';
    ctx.fillRect(56, focusY - 26, 656, 134);

    ctx.fillStyle = '#141413';
    ctx.font = 'italic 26px Newsreader, Georgia, serif';
    ctx.fillText('“Aggregate liability capped at twelve (12) months', 68, focusY + 12);
    ctx.fillText('of fees paid; consequential damages excluded.”', 68, focusY + 52);

    ctx.strokeStyle = '#2E6F40';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(68, focusY + 72);
    ctx.lineTo(565, focusY + 72);
    ctx.stroke();
  } else {
    if (mode === 'inspect') {
      ctx.fillStyle = 'rgba(217, 78, 40, 0.07)';
      ctx.fillRect(56, focusY - 26, 656, 134);
    }

    ctx.fillStyle = '#141413';
    ctx.font = 'italic 26px Newsreader, Georgia, serif';
    ctx.fillText('“Vendor shall indemnify Client from all claims', 68, focusY + 12);
    ctx.fillText('without any monetary limitation of liability.”', 68, focusY + 52);

    ctx.strokeStyle = '#D94E28';
    ctx.lineWidth = mode === 'inspect' ? 4 : 2.5;
    ctx.beginPath();
    ctx.moveTo(68, focusY + 72);
    ctx.lineTo(548, focusY + 72);
    ctx.stroke();
  }

  // Lower paragraph abstract typographic lines
  ctx.fillStyle = '#D5D2CC';
  const bottomWidths = [600, 625, 570, 610, 390];
  bottomWidths.forEach((w, idx) => {
    ctx.fillRect(68, 595 + idx * 34, w, 10);
  });

  // Minimal signature line
  ctx.strokeStyle = '#E6E4DF';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(68, 845);
  ctx.lineTo(310, 845);
  ctx.stroke();

  ctx.fillStyle = '#787774';
  ctx.font = '15px "JetBrains Mono", monospace';
  ctx.fillText('AUTHORIZED SIGNATURE', 68, 874);

  sheetTexture.needsUpdate = true;
}

export function Hero3DStage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef<LensFocusMode>('overview');
  const redrawRef = useRef<((mode: LensFocusMode) => void) | null>(null);

  const [mode, setMode] = useState<LensFocusMode>('overview');
  const [webglFailed, setWebglFailed] = useState(false);

  const handleModeChange = (nextMode: LensFocusMode) => {
    modeRef.current = nextMode;
    setMode(nextMode);
    redrawRef.current?.(nextMode);
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 360);

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    camera.position.set(0, 4.4, 5.2);
    camera.lookAt(0, 0, 0);

    // Soft Gallery Studio Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.92);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xfffcf7, 0.65);
    dirLight.position.set(3.5, 7, 4.5);
    scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0xf3efe6, 0.35);
    rimLight.position.set(-4, 3, -3);
    scene.add(rimLight);

    const assemblyGroup = new THREE.Group();
    scene.add(assemblyGroup);

    // Soft Contact Shadow Plane Beneath Card
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 256;
    const sCtx = shadowCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(128, 128, 18, 128, 128, 120);
      grad.addColorStop(0, 'rgba(20, 20, 19, 0.11)');
      grad.addColorStop(0.6, 'rgba(20, 20, 19, 0.04)');
      grad.addColorStop(1, 'rgba(20, 20, 19, 0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 256, 256);
    }

    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowPlaneGeo = new THREE.PlaneGeometry(4.4, 5.4);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.14;
    assemblyGroup.add(shadowPlane);

    // Minimal White Contract Card Texture
    const sheetCanvas = document.createElement('canvas');
    sheetCanvas.width = 768;
    sheetCanvas.height = 960;
    const ctx = sheetCanvas.getContext('2d');
    const sheetTexture = new THREE.CanvasTexture(sheetCanvas);
    sheetTexture.anisotropy = 4;

    if (ctx) {
      renderMinimalSheetTexture(ctx, sheetTexture, modeRef.current);
      redrawRef.current = (nextMode: LensFocusMode) => {
        renderMinimalSheetTexture(ctx, sheetTexture, nextMode);
      };
    }

    const cardGeo = new THREE.BoxGeometry(2.7, 0.025, 3.4);
    const cardTopMat = new THREE.MeshStandardMaterial({
      map: sheetTexture,
      roughness: 0.9,
      metalness: 0.0,
    });
    const cardEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xe6e4df,
      roughness: 0.85,
    });
    const cardMesh = new THREE.Mesh(cardGeo, [
      cardEdgeMat,
      cardEdgeMat,
      cardTopMat,
      cardEdgeMat,
      cardEdgeMat,
      cardEdgeMat,
    ]);
    assemblyGroup.add(cardMesh);

    const edgesGeo = new THREE.EdgesGeometry(cardGeo);
    const edgesMat = new THREE.LineBasicMaterial({ color: 0xd8d5ce });
    cardMesh.add(new THREE.LineSegments(edgesGeo, edgesMat));

    // Serene Floating Optical Glass Lens (Dieter Rams Precision Aesthetic)
    const lensGroup = new THREE.Group();
    lensGroup.position.set(0, 0.58, -0.1);
    assemblyGroup.add(lensGroup);

    const bezelGeo = new THREE.TorusGeometry(0.78, 0.032, 24, 72);
    const bezelMat = new THREE.MeshStandardMaterial({
      color: 0x2a2a28,
      roughness: 0.35,
      metalness: 0.65,
    });
    const bezelRing = new THREE.Mesh(bezelGeo, bezelMat);
    bezelRing.rotation.x = Math.PI / 2;
    lensGroup.add(bezelRing);

    const dotGeo = new THREE.SphereGeometry(0.024, 16, 16);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xd94e28 });
    const indexDot = new THREE.Mesh(dotGeo, dotMat);
    indexDot.position.set(0, 0.025, 0.78);
    lensGroup.add(indexDot);

    const glassGeo = new THREE.CylinderGeometry(0.76, 0.76, 0.035, 64);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.24,
      roughness: 0.06,
      metalness: 0.0,
      reflectivity: 0.9,
    });
    lensGroup.add(new THREE.Mesh(glassGeo, glassMat));

    const lensShadowGeo = new THREE.RingGeometry(0.72, 0.82, 64);
    const lensShadowMat = new THREE.MeshBasicMaterial({
      color: 0x141413,
      transparent: true,
      opacity: 0.05,
      side: THREE.DoubleSide,
    });
    const lensShadowMesh = new THREE.Mesh(lensShadowGeo, lensShadowMat);
    lensShadowMesh.rotation.x = -Math.PI / 2;
    lensShadowMesh.position.y = 0.015;
    assemblyGroup.add(lensShadowMesh);

    // Cursor Parallax & Gentle Drag Tilt State
    let pointerX = 0;
    let pointerY = 0;
    let isHovering = false;
    let isDragging = false;
    let prevDragX = 0;
    let prevDragY = 0;
    let dragRotY = 0;
    let dragRotX = 0;

    const handleMouseMove = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      pointerX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerY = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      isHovering = true;

      if (isDragging) {
        const dx = e.clientX - prevDragX;
        const dy = e.clientY - prevDragY;
        dragRotY += dx * 0.006;
        dragRotX = Math.max(-0.35, Math.min(0.35, dragRotX + dy * 0.005));
        prevDragX = e.clientX;
        prevDragY = e.clientY;
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      isDragging = true;
      prevDragX = e.clientX;
      prevDragY = e.clientY;
    };

    const handleMouseLeave = () => {
      isHovering = false;
      isDragging = false;
    };

    const handleMouseUp = () => {
      isDragging = false;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        isDragging = true;
        prevDragX = e.touches[0].clientX;
        prevDragY = e.touches[0].clientY;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const rect = container.getBoundingClientRect();
        pointerX = ((e.touches[0].clientX - rect.left) / rect.width) * 2 - 1;
        pointerY = ((e.touches[0].clientY - rect.top) / rect.height) * 2 - 1;
        isHovering = true;

        if (isDragging) {
          const dx = e.touches[0].clientX - prevDragX;
          const dy = e.touches[0].clientY - prevDragY;
          dragRotY += dx * 0.006;
          dragRotX = Math.max(-0.35, Math.min(0.35, dragRotX + dy * 0.005));
          prevDragX = e.touches[0].clientX;
          prevDragY = e.touches[0].clientY;
        }
      }
    };

    const handleTouchEnd = () => {
      isDragging = false;
    };

    container.addEventListener('mousemove', handleMouseMove);
    container.addEventListener('mousedown', handleMouseDown);
    container.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 280);
      const h = Math.max(container.clientHeight, 340);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let frameId = 0;

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const activeMode = modeRef.current;

      let targetLensX = 0;
      let targetLensZ = -0.08;
      let targetLensY = 0.62;
      let targetCamY = 4.4;
      let targetCamZ = 5.2;

      if (activeMode === 'inspect') {
        targetLensX = -0.15;
        targetLensZ = -0.06;
        targetLensY = 0.36;
        targetCamY = 3.7;
        targetCamZ = 4.3;
      } else if (activeMode === 'redline') {
        targetLensX = 0.12;
        targetLensZ = -0.06;
        targetLensY = 0.44;
        targetCamY = 3.9;
        targetCamZ = 4.6;
      }

      if (isHovering && !isDragging) {
        targetLensX += pointerX * 0.45;
        targetLensZ += pointerY * 0.45;
      } else if (!isHovering) {
        targetLensX += Math.sin(t * 0.6) * 0.12;
        targetLensZ += Math.cos(t * 0.45) * 0.08;
      }

      lensGroup.position.x += (targetLensX - lensGroup.position.x) * 0.06;
      lensGroup.position.z += (targetLensZ - lensGroup.position.z) * 0.06;
      lensGroup.position.y += (targetLensY + Math.sin(t * 1.4) * 0.018 - lensGroup.position.y) * 0.06;

      lensGroup.rotation.z = (targetLensX - lensGroup.position.x) * -0.25;
      lensGroup.rotation.x = (targetLensZ - lensGroup.position.z) * 0.25;

      lensShadowMesh.position.x = lensGroup.position.x;
      lensShadowMesh.position.z = lensGroup.position.z;

      assemblyGroup.rotation.y += (dragRotY - assemblyGroup.rotation.y) * 0.08;
      assemblyGroup.rotation.x += (dragRotX - assemblyGroup.rotation.x) * 0.08;

      camera.position.y += (targetCamY - camera.position.y) * 0.05;
      camera.position.z += (targetCamZ - camera.position.z) * 0.05;
      camera.lookAt(0, 0, 0);

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(frameId);
      redrawRef.current = null;
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      container.removeEventListener('mousemove', handleMouseMove);
      container.removeEventListener('mousedown', handleMouseDown);
      container.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('mouseup', handleMouseUp);
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);

      shadowTex.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      sheetTexture.dispose();
      cardGeo.dispose();
      cardTopMat.dispose();
      cardEdgeMat.dispose();
      edgesGeo.dispose();
      edgesMat.dispose();
      bezelGeo.dispose();
      bezelMat.dispose();
      dotGeo.dispose();
      dotMat.dispose();
      glassGeo.dispose();
      glassMat.dispose();
      lensShadowGeo.dispose();
      lensShadowMat.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <section className="rams-stage-shell" aria-label="Interactive 3D Optical Glass Lens Contract Stage">
      <div ref={containerRef} className="rams-viewport-card">
        {!webglFailed ? (
          <canvas ref={canvasRef} className="rams-canvas" />
        ) : (
          <div className="rams-webgl-fallback">
            <p className="rams-fallback-quote">“Vendor shall indemnify Client without limitation.”</p>
            <p className="rams-fallback-ref">§ 8.2 — Uncapped Liability Detected</p>
          </div>
        )}

        <div className="rams-viewport-caption">
          <span>{MODE_LABELS[mode]}</span>
          <span className="rams-caption-hint">DRAG TO TILT • HOVER TO FOCUS</span>
        </div>
      </div>

      <div className="rams-pill-toggle-wrap">
        <div className="rams-pill-group" role="group" aria-label="3D Lens Focus Mode">
          <button
            type="button"
            className="rams-pill-btn"
            aria-pressed={mode === 'overview'}
            onClick={() => handleModeChange('overview')}
          >
            Overview
          </button>
          <button
            type="button"
            className="rams-pill-btn"
            aria-pressed={mode === 'inspect'}
            onClick={() => handleModeChange('inspect')}
          >
            Inspect Clause
          </button>
          <button
            type="button"
            className="rams-pill-btn"
            aria-pressed={mode === 'redline'}
            onClick={() => handleModeChange('redline')}
          >
            Redline
          </button>
        </div>
      </div>
    </section>
  );
}
