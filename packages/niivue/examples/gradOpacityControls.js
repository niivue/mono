export function bindGradOpacityControls(
  nv,
  { opacitySlider, silhouetteSlider, gradSlider, matcapSelect, clipCheck },
) {
  opacitySlider.oninput = function () {
    nv.volumeGradientOpacity = Number(this.value) / 100
  }
  silhouetteSlider.oninput = function () {
    nv.volumeSilhouette = Number(this.value) / 100
  }
  gradSlider.oninput = function () {
    nv.volumeIllumination = Number(this.value) / 100
    matcapSelect.disabled = Number(this.value) < 1
  }
  matcapSelect.onchange = async function () {
    await nv.loadMatcap(this.value)
  }
  // Depth 2 is the "no clip" sentinel; 0.35/290/0 opens the left hemisphere.
  clipCheck.onclick = function () {
    nv.setClipPlane([this.checked ? 0.35 : 2, 290, 0])
    nv.renderDragMode = this.checked ? 'clipPlane' : 'match'
  }
  return () => {
    opacitySlider.oninput()
    silhouetteSlider.oninput()
    gradSlider.oninput()
    clipCheck.onclick()
  }
}
