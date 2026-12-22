import { Component, useLayoutEffect, type ReactNode } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { graphicsFailed, graphicsRendered } from './graphics'

// R3F forwards root creation / component errors to its parent React tree.
export class GraphicsBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    if (!this.props.fallback) graphicsFailed()
  }
  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children
  }
}

export function GraphicsFrame() {
  const gl = useThree((s) => s.gl)
  useLayoutEffect(() => {
    const canvas = gl.domElement
    function lost(e: Event) {
      e.preventDefault()
      if (canvas.isConnected) graphicsFailed()
    }
    canvas.addEventListener('webglcontextlost', lost)
    const previous = gl.debug.onShaderError
    gl.debug.onShaderError = graphicsFailed
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      gl.debug.onShaderError = previous
    }
  }, [gl])
  // A positive priority takes over R3F's single render pass, which otherwise
  // runs outside React's error boundaries. Only a real first frame counts.
  useFrame(({ scene, camera }) => {
    if (!gl.domElement.isConnected) return
    try {
      gl.render(scene, camera)
      if (gl.getContext().isContextLost()) graphicsFailed()
      else graphicsRendered()
    } catch {
      graphicsFailed()
    }
  }, 1)
  return null
}
