import type { Color } from './palette';

/** The floats of one node on the GPU, in order. */
export const FIELD = { x: 0, y: 1, z: 2, width: 3, height: 4, radius: 5, spin: 6, flip: 7, blur: 8, red: 9, alpha: 12, text: 13, uv: 14 } as const;
export const STRIDE = 18;

export interface View {
	rotation: number[];
	scale: number;
	distance: number;
	centre: [number, number];
	size: [number, number];
	sheen: number;
}

const VERTEX = `#version 300 es
layout(location=0) in vec2 corner; layout(location=1) in vec3 position; layout(location=2) in vec2 size; layout(location=3) in vec4 shape;
layout(location=4) in vec4 tint; layout(location=5) in vec4 uv; layout(location=6) in float text;
uniform mat3 rotation; uniform float scale, distance_; uniform vec2 centre, viewport;
out vec2 vLocal, vHalf, vUv, vPlane; out vec4 vTint; out float vText, vRadius, vBlur;
void main() {
  vec2 local = corner * (size + (shape.w + 1.5) * 2.);
  vLocal = local; vHalf = size * .5; vRadius = min(shape.x, min(size.x, size.y) * .5); vBlur = shape.w; vTint = tint; vText = text;
  vUv = mix(uv.xy, uv.zw, local / max(size, vec2(.001)) + .5);
  float c = cos(shape.z), s = sin(shape.z);
  vec3 p = vec3(local.x, local.y * c, local.y * s);
  c = cos(shape.y); s = sin(shape.y);
  p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
  vPlane = p.xy + position.xy;
  p = rotation * (p + position) * scale;
  float w = max(.05, 1. - p.z / distance_);
  gl_Position = vec4(((centre * w + p.xy) / viewport * 2. - w) * vec2(1., -1.), 0., w);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vLocal, vHalf, vUv, vPlane; in vec4 vTint; in float vText, vRadius, vBlur;
uniform sampler2D atlas; uniform float sheen; out vec4 colour;
void main() {
  vec2 d = abs(vLocal) - vHalf + vRadius;
  float edge = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - vRadius;
  vec2 soft = smoothstep(-vBlur, vBlur, vHalf - abs(vLocal));
  float shape = vBlur > 0. ? soft.x * soft.y : clamp(.5 - edge / max(fwidth(edge), .0001), 0., 1.);
  float glyph = texture(atlas, vUv, -.6).a * step(abs(vLocal.x), vHalf.x) * step(abs(vLocal.y), vHalf.y);
  vec3 c = vTint.rgb;
  if (vBlur <= 0.) {
    float smallest = min(vHalf.x, vHalf.y), light = (vPlane.x + vPlane.y * .55 - sheen) / 150.;
    c += vec3(.15, .07, .10) * exp(-light * light) * (1. - .6 * c.g);
    c *= 1. - .07 * vLocal.y / max(vHalf.y, 1.) * (1. - vText) * step(6., smallest);
    c += .11 * (1. - vText) * step(12., smallest) * smoothstep(-2.2, -.6, edge) * smoothstep(.2, -1., vLocal.y / vHalf.y);
  }
  colour = vec4(clamp(c, 0., 1.), 1.) * vTint.a * mix(shape, glyph, vText);
}`;

/** Draws nodes as instances of one rounded rectangle, in the order given. */
export class Renderer {
	private readonly gl: WebGL2RenderingContext;
	private readonly uniforms: Record<string, WebGLUniformLocation | null>;
	private readonly instances: WebGLBuffer;

	private constructor(gl: WebGL2RenderingContext) {
		this.gl = gl;
		const program = gl.createProgram()!;
		for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
			const shader = gl.createShader(type)!;
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			gl.attachShader(program, shader);
		}
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'shader error');
		gl.useProgram(program);
		this.uniforms = Object.fromEntries(['rotation', 'scale', 'distance_', 'centre', 'viewport', 'sheen'].map((name) => [name, gl.getUniformLocation(program, name)]));

		gl.bindVertexArray(gl.createVertexArray());
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		this.instances = gl.createBuffer()!;
		gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
		for (const [location, length, offset] of [[1, 3, FIELD.x], [2, 2, FIELD.width], [3, 4, FIELD.radius], [4, 4, FIELD.red], [5, 4, FIELD.uv], [6, 1, FIELD.text]]) {
			gl.enableVertexAttribArray(location);
			gl.vertexAttribPointer(location, length, gl.FLOAT, false, STRIDE * 4, offset * 4);
			gl.vertexAttribDivisor(location, 1);
		}
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
	}

	/** Returns null where WebGL 2 is not available. */
	static create(canvas: HTMLCanvasElement): Renderer | null {
		const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
		return gl && new Renderer(gl);
	}

	upload(atlas: HTMLCanvasElement) {
		const { gl } = this;
		gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
		gl.generateMipmap(gl.TEXTURE_2D);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
	}

	draw(nodes: Float32Array, page: Color, view: View) {
		const { gl, uniforms } = this;
		gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
		gl.clearColor(...page, 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.uniformMatrix3fv(uniforms.rotation, true, view.rotation);
		gl.uniform1f(uniforms.scale, view.scale);
		gl.uniform1f(uniforms.distance_, view.distance);
		gl.uniform2f(uniforms.centre, ...view.centre);
		gl.uniform2f(uniforms.viewport, ...view.size);
		gl.uniform1f(uniforms.sheen, view.sheen);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
		gl.bufferData(gl.ARRAY_BUFFER, nodes, gl.DYNAMIC_DRAW);
		gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nodes.length / STRIDE);
	}
}
