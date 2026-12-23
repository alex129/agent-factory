#!/usr/bin/env node
import { createRequire as __createRequire } from 'node:module';
const require = __createRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a2, b) => (typeof require !== "undefined" ? require : a2)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/identity.js"(exports) {
    "use strict";
    var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
    var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
    var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
    var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
    var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
    var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
    var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap3 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar2 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq2 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode2(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar2(node) || isCollection(node)) && !!node.anchor;
    exports.ALIAS = ALIAS;
    exports.DOC = DOC;
    exports.MAP = MAP;
    exports.NODE_TYPE = NODE_TYPE;
    exports.PAIR = PAIR;
    exports.SCALAR = SCALAR;
    exports.SEQ = SEQ;
    exports.hasAnchor = hasAnchor;
    exports.isAlias = isAlias;
    exports.isCollection = isCollection;
    exports.isDocument = isDocument;
    exports.isMap = isMap3;
    exports.isNode = isNode2;
    exports.isPair = isPair;
    exports.isScalar = isScalar2;
    exports.isSeq = isSeq2;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/visit.js"(exports) {
    "use strict";
    var identity = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit2(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit2.BREAK = BREAK;
    visit2.SKIP = SKIP;
    visit2.REMOVE = REMOVE;
    function visit_(key, node, visitor, path15) {
      const ctrl = callVisitor(key, node, visitor, path15);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path15, ctrl);
        return visit_(key, ctrl, visitor, path15);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path15 = Object.freeze(path15.concat(node));
          for (let i2 = 0; i2 < node.items.length; ++i2) {
            const ci = visit_(i2, node.items[i2], visitor, path15);
            if (typeof ci === "number")
              i2 = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i2, 1);
              i2 -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path15 = Object.freeze(path15.concat(node));
          const ck = visit_("key", node.key, visitor, path15);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path15);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path15) {
      const ctrl = await callVisitor(key, node, visitor, path15);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path15, ctrl);
        return visitAsync_(key, ctrl, visitor, path15);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path15 = Object.freeze(path15.concat(node));
          for (let i2 = 0; i2 < node.items.length; ++i2) {
            const ci = await visitAsync_(i2, node.items[i2], visitor, path15);
            if (typeof ci === "number")
              i2 = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i2, 1);
              i2 -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path15 = Object.freeze(path15.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path15);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path15);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path15) {
      if (typeof visitor === "function")
        return visitor(key, node, path15);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path15);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path15);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path15);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path15);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path15);
      return void 0;
    }
    function replaceNode(key, path15, node) {
      const parent = path15[path15.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports.visit = visit2;
    exports.visitAsync = visitAsync;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/directives.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit2 = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit2.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports.Directives = Directives;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/anchors.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit2 = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit2.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i2 = 1; true; ++i2) {
        const name = `${prefix}${i2}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports.anchorIsValid = anchorIsValid;
    exports.anchorNames = anchorNames;
    exports.createNodeAnchors = createNodeAnchors;
    exports.findNewAnchor = findNewAnchor;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/applyReviver.js"(exports) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i2 = 0, len = val.length; i2 < len; ++i2) {
            const v0 = val[i2];
            const v1 = applyReviver(reviver, val, String(i2), v0);
            if (v1 === void 0)
              delete val[i2];
            else if (v1 !== v0)
              val[i2] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports.applyReviver = applyReviver;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/toJS.js"(exports) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i2) => toJS(v, String(i2), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports.toJS = toJS;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Node.js"(exports) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports.NodeBase = NodeBase;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Alias.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var visit2 = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit2.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        if (found && ctx) {
          const { anchors: anchors2, doc: doc2, maxAliasCount } = ctx;
          let data = anchors2.get(found);
          if (!data) {
            toJS.toJS(found, null, ctx);
            data = anchors2.get(found);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found, anchors2);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c3 = getAliasCount(doc, item, anchors2);
          if (c3 > count)
            count = c3;
        }
        return count;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports.Alias = Alias;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports.Scalar = Scalar;
    exports.isScalarValue = isScalarValue;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/createNode.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t2) => t2.tag === tagName);
        const tagObj = match.find((t2) => !t2.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t2) => t2.identify?.(value) && !t2.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports.createNode = createNode;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Collection.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path15, value) {
      let v = value;
      for (let i2 = path15.length - 1; i2 >= 0; --i2) {
        const k = path15[i2];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a2 = [];
          a2[k] = v;
          v = a2;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path15) => path15 == null || typeof path15 === "object" && !!path15[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path15, value) {
        if (isEmptyPath(path15))
          this.add(value);
        else {
          const [key, ...rest] = path15;
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path15) {
        const [key, ...rest] = path15;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path15, keepScalar) {
        const [key, ...rest] = path15;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n3 = node.value;
          return n3 == null || allowScalar && identity.isScalar(n3) && n3.value == null && !n3.commentBefore && !n3.comment && !n3.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path15) {
        const [key, ...rest] = path15;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path15, value) {
        const [key, ...rest] = path15;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports.Collection = Collection;
    exports.collectionFromPath = collectionFromPath;
    exports.isEmptyPath = isEmptyPath;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyComment.js"(exports) {
    "use strict";
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
    exports.indentComment = indentComment;
    exports.lineComment = lineComment;
    exports.stringifyComment = stringifyComment;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/foldFlowLines.js"(exports) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text2, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text2;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text2.length <= endStep)
        return text2;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i2 = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i2 = consumeMoreIndentedLines(text2, i2, indent.length);
        if (i2 !== -1)
          end = i2 + endStep;
      }
      for (let ch; ch = text2[i2 += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i2;
          switch (text2[i2 + 1]) {
            case "x":
              i2 += 3;
              break;
            case "u":
              i2 += 5;
              break;
            case "U":
              i2 += 9;
              break;
            default:
              i2 += 1;
          }
          escEnd = i2;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i2 = consumeMoreIndentedLines(text2, i2, indent.length);
          end = i2 + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text2[i2 + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i2;
          }
          if (i2 >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text2[i2 += 1];
                overflow = true;
              }
              const j = i2 > escEnd + 1 ? i2 - 2 : escStart - 1;
              if (escapedFolds[j])
                return text2;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text2;
      if (onFold)
        onFold();
      let res = text2.slice(0, folds[0]);
      for (let i3 = 0; i3 < folds.length; ++i3) {
        const fold = folds[i3];
        const end2 = folds[i3 + 1] || text2.length;
        if (fold === 0)
          res = `
${indent}${text2.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text2[fold]}\\`;
          res += `
${indent}${text2.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text2, i2, indent) {
      let end = i2;
      let start = i2 + 1;
      let ch = text2[start];
      while (ch === " " || ch === "	") {
        if (i2 < start + indent) {
          ch = text2[++i2];
        } else {
          do {
            ch = text2[++i2];
          } while (ch && ch !== "\n");
          end = i2;
          start = i2 + 1;
          ch = text2[start];
        }
      }
      return end;
    }
    exports.FOLD_BLOCK = FOLD_BLOCK;
    exports.FOLD_FLOW = FOLD_FLOW;
    exports.FOLD_QUOTED = FOLD_QUOTED;
    exports.foldFlowLines = foldFlowLines;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyString.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    function lineLengthOverLimit(str, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str.length;
      if (strLen <= limit)
        return false;
      for (let i2 = 0, start = 0; i2 < strLen; ++i2) {
        if (str[i2] === "\n") {
          if (i2 - start > limit)
            return true;
          start = i2 + 1;
          if (strLen - start <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str = "";
      let start = 0;
      for (let i2 = 0, ch = json[i2]; ch; ch = json[++i2]) {
        if (ch === " " && json[i2 + 1] === "\\" && json[i2 + 2] === "n") {
          str += json.slice(start, i2) + "\\ ";
          i2 += 1;
          start = i2;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i2 + 1]) {
            case "u":
              {
                str += json.slice(start, i2);
                const code = json.substr(i2 + 2, 4);
                switch (code) {
                  case "0000":
                    str += "\\0";
                    break;
                  case "0007":
                    str += "\\a";
                    break;
                  case "000b":
                    str += "\\v";
                    break;
                  case "001b":
                    str += "\\e";
                    break;
                  case "0085":
                    str += "\\N";
                    break;
                  case "00a0":
                    str += "\\_";
                    break;
                  case "2028":
                    str += "\\L";
                    break;
                  case "2029":
                    str += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str += "\\x" + code.substr(2);
                    else
                      str += json.substr(i2, 6);
                }
                i2 += 5;
                start = i2 + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i2 + 2] === '"' || json.length < minMultiLineLength) {
                i2 += 1;
              } else {
                str += json.slice(start, i2) + "\n\n";
                while (json[i2 + 2] === "\\" && json[i2 + 3] === "n" && json[i2 + 4] !== '"') {
                  str += "\n";
                  i2 += 2;
                }
                str += indent;
                if (json[i2 + 2] === " ")
                  str += "\\";
                i2 += 1;
                start = i2 + 1;
              }
              break;
            default:
              i2 += 1;
          }
      }
      str = start ? str + json.slice(start) : json;
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start) {
        value = value.substring(start.length);
        start = start.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t2 = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t2);
        if (res === null)
          throw new Error(`Unsupported default string type ${t2}`);
      }
      return res;
    }
    exports.stringifyString = stringifyString;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringify.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
        inFlow,
        options: opt
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t2) => t2.tag === item.tag);
        if (match.length > 0)
          return match.find((t2) => t2.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t2) => t2.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t2) => t2.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t2) => t2.format === item.format) ?? match.find((t2) => !t2.format);
      } else {
        obj = item;
        tagObj = tags.find((t2) => t2.nodeClass && obj instanceof t2.nodeClass);
      }
      if (!tagObj) {
        const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
    }
    exports.createStringifyContext = createStringifyContext;
    exports.stringify = stringify;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyPair.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str === "" ? "?" : explicitKey ? `? ${str}` : str;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str = `? ${str}`;
        if (keyComment && !keyCommentDone) {
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
    }
    exports.stringifyPair = stringifyPair;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/log.js"(exports) {
    "use strict";
    var node_process = __require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports.debug = debug;
    exports.warn = warn;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports.addMergeToJSMap = addMergeToJSMap;
    exports.isMergeKey = isMergeKey;
    exports.merge = merge;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports) {
    "use strict";
    var log2 = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log2.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/Pair.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports.Pair = Pair;
    exports.createPair = createPair;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyCollection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i2 = 0; i2 < items.length; ++i2) {
        const item = items[i2];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str2 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str2);
      }
      let str;
      if (lines.length === 0) {
        str = flowChars.start + flowChars.end;
      } else {
        str = lines[0];
        for (let i2 = 1; i2 < lines.length; ++i2) {
          const line = lines[i2];
          str += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i2 = 0; i2 < items.length; ++i2) {
        const item = items[i2];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
        if (i2 < items.length - 1) {
          str += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str += ",";
          }
        }
        if (comment)
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
        lines.push(str);
        linesAtValue = lines.length;
      }
      const { start, end } = flowChars;
      if (lines.length === 0) {
        return start + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str = start;
          for (const line of lines)
            str += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str}
${indent}${end}`;
        } else {
          return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports.stringifyCollection = stringifyCollection;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/YAMLMap.js"(exports) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap2 = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i2 = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i2 === -1)
            this.items.push(_pair);
          else
            this.items.splice(i2, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports.YAMLMap = YAMLMap2;
    exports.findPair = findPair;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/map.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLMap2 = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap2.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap2.YAMLMap.from(schema, obj, ctx)
    };
    exports.map = map;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/nodes/YAMLSeq.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i2 = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i2++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i2 = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i2++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports.YAMLSeq = YAMLSeq;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/seq.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports.seq = seq;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/string.js"(exports) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports.string = string;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/common/null.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports.nullTag = nullTag;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports.boolTag = boolTag;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyNumber.js"(exports) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n3 = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n3) && !n3.includes("e")) {
        let i2 = n3.indexOf(".");
        if (i2 < 0) {
          i2 = n3.length;
          n3 += ".";
        }
        let d = minFractionDigits - (n3.length - i2 - 1);
        while (d-- > 0)
          n3 += "0";
      }
      return n3;
    }
    exports.stringifyNumber = stringifyNumber;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/core/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports.schema = schema;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/json/schema.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str) => str,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports.schema = schema;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports) {
    "use strict";
    var node_buffer = __require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i2 = 0; i2 < str.length; ++i2)
            buffer[i2] = str.charCodeAt(i2);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i2 = 0; i2 < buf.length; ++i2)
            s += String.fromCharCode(buf[i2]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n3 = Math.ceil(str.length / lineWidth);
          const lines = new Array(n3);
          for (let i2 = 0, o = 0; i2 < n3; ++i2, o += lineWidth) {
            lines[i2] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
    exports.binary = binary;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i2 = 0; i2 < seq.items.length; ++i2) {
          let item = seq.items[i2];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i2] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i2 = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i2++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports.createPairs = createPairs;
    exports.pairs = pairs;
    exports.resolvePairs = resolvePairs;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap2.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap2.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap2.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap2.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap2.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports.YAMLOMap = YAMLOMap;
    exports.omap = omap;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports.falseTag = falseTag;
    exports.trueTag = trueTag;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n4 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n4 : n4;
      }
      const n3 = parseInt(str, radix);
      return sign === "-" ? -1 * n3 : n3;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intBin = intBin;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap2.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap2.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap2.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap2.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports.YAMLSet = YAMLSet;
    exports.set = set;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n3) => asBigInt ? BigInt(n3) : Number(n3);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n3) => n3;
      if (typeof value === "bigint")
        num = (n3) => BigInt(n3);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n3) => String(n3).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str) {
        const match = str.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports.floatTime = floatTime;
    exports.intTime = intTime;
    exports.timestamp = timestamp;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports.schema = schema;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/tags.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports.coreKnownTags = coreKnownTags;
    exports.getTags = getTags;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/schema/Schema.js"(exports) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a2, b) => a2.key < b.key ? -1 : a2.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports.Schema = Schema;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/stringify/stringifyDocument.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports.stringifyDocument = stringifyDocument;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/doc/Document.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path15, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path15, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path15) {
        if (Collection.isEmptyPath(path15)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path15) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path15, keepScalar) {
        if (Collection.isEmptyPath(path15))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path15, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path15) {
        if (Collection.isEmptyPath(path15))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path15) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path15, value) {
        if (Collection.isEmptyPath(path15)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path15), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path15, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports.Document = Document;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/errors.js"(exports) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports.YAMLError = YAMLError;
    exports.YAMLParseError = YAMLParseError;
    exports.YAMLWarning = YAMLWarning;
    exports.prettifyError = prettifyError;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-props.js"(exports) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports.resolveProps = resolveProps;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-contains-newline.js"(exports) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports.containsNewline = containsNewline;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-map-includes.js"(exports) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a2, b) => a2 === b || identity.isScalar(a2) && identity.isScalar(b) && a2.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports.mapIncludes = mapIncludes;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-map.js"(exports) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap2 = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap2.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-seq.js"(exports) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-end.js"(exports) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports.resolveEnd = resolveEnd;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap3 = fc.start.source === "{";
      const fcName = isMap3 ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap3 ? YAMLMap2.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i2 = 0; i2 < fc.items.length; ++i2) {
        const collItem = fc.items[i2];
        const { start, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i2 === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i2 < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap3 && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i2 === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap3 && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap3 && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap3) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap2.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap3 ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap2.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t2) => t2.tag === tagName && t2.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports.composeCollection = composeCollection;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i2 = lines.length - 1; i2 >= 0; --i2) {
        const content = lines[i2][1];
        if (content === "" || content === "\r")
          chompStart = i2;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i2 = 0; i2 < chompStart; ++i2) {
        const [indent, content] = lines[i2];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i2;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i2 = lines.length - 1; i2 >= chompStart; --i2) {
        if (lines[i2][0].length > trimIndent)
          chompStart = i2 + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i2 = 0; i2 < contentStart; ++i2)
        value += lines[i2][0].slice(trimIndent) + "\n";
      for (let i2 = contentStart; i2 < chompStart; ++i2) {
        let [indent, content] = lines[i2];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i2 = chompStart; i2 < lines.length; ++i2)
            value += "\n" + lines[i2][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i2 = 1; i2 < source.length; ++i2) {
        const ch = source[i2];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n3 = Number(ch);
          if (!indent && n3)
            indent = n3;
          else if (error === -1)
            error = offset + i2;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i2 = 1; i2 < props.length; ++i2) {
        const token = props[i2];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i2 = 1; i2 < split.length; i2 += 2)
        lines.push([split[i2], split[i2 + 1]]);
      return lines;
    }
    exports.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return unfoldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function unfoldLines(source) {
      const line = /(.*?)\r?\n/sy;
      let match = line.exec(source);
      if (!match)
        return source;
      let trimEnd, trimBoth;
      try {
        trimEnd = new RegExp("(?<![ 	])[ 	]+$");
        trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
      } catch {
        trimEnd = /[ \t]+$/;
        trimBoth = /^[ \t]+|[ \t]+$/g;
      }
      let res = match[1].replace(trimEnd, "");
      let sep = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + lm;
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i2 = 1; i2 < source.length - 1; ++i2) {
        const ch = source[i2];
        if (ch === "\r" && source[i2 + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i2);
          res += fold;
          i2 = offset;
        } else if (ch === "\\") {
          let next = source[++i2];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i2 + 1];
            while (next === " " || next === "	")
              next = source[++i2 + 1];
          } else if (next === "\r" && source[i2 + 1] === "\n") {
            next = source[++i2 + 1];
            while (next === " " || next === "	")
              next = source[++i2 + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i2 + 1, length, onError);
            i2 += length;
          } else {
            const raw = source.substr(i2 - 1, 2);
            onError(i2 - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i2;
          let next = source[i2 + 1];
          while (next === " " || next === "	")
            next = source[++i2 + 1];
          if (next !== "\n" && !(next === "\r" && source[i2 + 2] === "\n"))
            res += i2 > wsStart ? source.slice(wsStart, i2 + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports.composeScalar = composeScalar;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i2 = pos - 1; i2 >= 0; --i2) {
          let st = before[i2];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i2];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i2];
          }
          break;
        }
      }
      return offset;
    }
    exports.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-node.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports.composeEmptyNode = composeEmptyNode;
    exports.composeNode = composeNode;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/compose-doc.js"(exports) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports.composeDoc = composeDoc;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/compose/composer.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i2 = 0; i2 < prelude.length; ++i2) {
        const source = prelude[i2];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i2 + 1]?.[0] !== "#")
              i2 += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i2 = 0; i2 < this.errors.length; ++i2)
            doc.errors.push(this.errors[i2]);
          for (let i2 = 0; i2 < this.warnings.length; ++i2)
            doc.warnings.push(this.warnings[i2]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports.Composer = Composer;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-scalar.js"(exports) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports.createScalarToken = createScalarToken;
    exports.resolveAsScalar = resolveAsScalar;
    exports.setScalarValue = setScalarValue;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-stringify.js"(exports) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports.stringify = stringify;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst-visit.js"(exports) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit2(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit2.BREAK = BREAK;
    visit2.SKIP = SKIP;
    visit2.REMOVE = REMOVE;
    visit2.itemAtPath = (cst, path15) => {
      let item = cst;
      for (const [field, index] of path15) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit2.parentCollection = (cst, path15) => {
      const parent = visit2.itemAtPath(cst, path15.slice(0, -1));
      const field = path15[path15.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path15, item, visitor) {
      let ctrl = visitor(item, path15);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i2 = 0; i2 < token.items.length; ++i2) {
            const ci = _visit(Object.freeze(path15.concat([[field, i2]])), token.items[i2], visitor);
            if (typeof ci === "number")
              i2 = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i2, 1);
              i2 -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path15);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path15) : ctrl;
    }
    exports.visit = visit2;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/cst.js"(exports) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar2 = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports.createScalarToken = cstScalar.createScalarToken;
    exports.resolveAsScalar = cstScalar.resolveAsScalar;
    exports.setScalarValue = cstScalar.setScalarValue;
    exports.stringify = cstStringify.stringify;
    exports.visit = cstVisit.visit;
    exports.BOM = BOM;
    exports.DOCUMENT = DOCUMENT;
    exports.FLOW_END = FLOW_END;
    exports.SCALAR = SCALAR;
    exports.isCollection = isCollection;
    exports.isScalar = isScalar2;
    exports.prettyToken = prettyToken;
    exports.tokenType = tokenType;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/lexer.js"(exports) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i2 = this.pos;
        let ch = this.buffer[i2];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i2];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i2 + 1] === "\n";
        return false;
      }
      charAt(n3) {
        return this.buffer[this.pos + n3];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n3) {
        return this.pos + n3 <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n3) {
        return this.buffer.substr(this.pos, n3);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n3 = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n3);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n3 = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n3;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n3 = yield* this.pushIndicators();
        switch (line[n3]) {
          case "#":
            yield* this.pushCount(line.length - n3);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n3 += yield* this.parseBlockScalarHeader();
            n3 += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n3);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n3 = 0;
        while (line[n3] === ",") {
          n3 += yield* this.pushCount(1);
          n3 += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n3 += yield* this.pushIndicators();
        switch (line[n3]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n3);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n3 = 0;
            while (this.buffer[end - 1 - n3] === "\\")
              n3 += 1;
            if (n3 % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i2 = this.pos;
        while (true) {
          const ch = this.buffer[++i2];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i3 = this.pos; ch = this.buffer[i3]; ++i3) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i3;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i3 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i2 = nl + 1;
        ch = this.buffer[i2];
        while (ch === " ")
          ch = this.buffer[++i2];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i2];
          nl = i2 - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i3 = nl - 1;
            let ch2 = this.buffer[i3];
            if (ch2 === "\r")
              ch2 = this.buffer[--i3];
            const lastChar = i3;
            while (ch2 === " ")
              ch2 = this.buffer[--i3];
            if (ch2 === "\n" && i3 >= this.pos && i3 + 1 + indent > lastChar)
              nl = i3;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i2 = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i2]) {
          if (ch === ":") {
            const next = this.buffer[i2 + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i2;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i2 + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i2 += 1;
                ch = "\n";
                next = this.buffer[i2 + 1];
              } else
                end = i2;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i2 + 1);
              if (cs === -1)
                break;
              i2 = Math.max(i2, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i2;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n3) {
        if (n3 > 0) {
          yield this.buffer.substr(this.pos, n3);
          this.pos += n3;
          return n3;
        }
        return 0;
      }
      *pushToIndex(i2, allowEmpty) {
        const s = this.buffer.slice(this.pos, i2);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n3 = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n3 += yield* this.pushTag();
              n3 += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n3 += yield* this.pushUntil(isNotAnchorChar);
              n3 += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n3 += yield* this.pushCount(1);
                n3 += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n3;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i2 = this.pos + 2;
          let ch = this.buffer[i2];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i2];
          return yield* this.pushToIndex(ch === ">" ? i2 + 1 : i2, false);
        } else {
          let i2 = this.pos + 1;
          let ch = this.buffer[i2];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i2];
            else if (ch === "%" && hexDigits.has(this.buffer[i2 + 1]) && hexDigits.has(this.buffer[i2 + 2])) {
              ch = this.buffer[i2 += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i2, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i2 = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i2];
        } while (ch === " " || allowTabs && ch === "	");
        const n3 = i2 - this.pos;
        if (n3 > 0) {
          yield this.buffer.substr(this.pos, n3);
          this.pos = i2;
        }
        return n3;
      }
      *pushUntil(test) {
        let i2 = this.pos;
        let ch = this.buffer[i2];
        while (!test(ch))
          ch = this.buffer[++i2];
        return yield* this.pushToIndex(i2, false);
      }
    };
    exports.Lexer = Lexer;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/line-counter.js"(exports) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports.LineCounter = LineCounter;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/parse/parser.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list, type) {
      for (let i2 = 0; i2 < list.length; ++i2)
        if (list[i2].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list) {
      for (let i2 = 0; i2 < list.length; ++i2) {
        switch (list[i2].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i2;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i2 = prev.length;
      loop: while (--i2 >= 0) {
        switch (prev[i2].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i2]?.type === "space") {
      }
      return prev.splice(i2, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i2 = 0; i2 < source.length; ++i2)
          target.push(source[i2]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n3) {
        return this.stack[this.stack.length - n3];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i2 = 0; i2 < it.sep.length; ++i2) {
              const st = it.sep[i2];
              switch (st.type) {
                case "newline":
                  nl.push(i2);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs5 = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs5, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs5);
              } else {
                Object.assign(it, { key: fs5, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs5 = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs5, sep: [] });
              else if (it.sep)
                this.stack.push(fs5);
              else
                Object.assign(it, { key: fs5, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports.Parser = Parser;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/public-api.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log2 = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument4(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument4(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log2.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports.parse = parse;
    exports.parseAllDocuments = parseAllDocuments;
    exports.parseDocument = parseDocument4;
    exports.stringify = stringify;
  }
});

// node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/index.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap2 = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit2 = require_visit();
    exports.Composer = composer.Composer;
    exports.Document = Document.Document;
    exports.Schema = Schema.Schema;
    exports.YAMLError = errors.YAMLError;
    exports.YAMLParseError = errors.YAMLParseError;
    exports.YAMLWarning = errors.YAMLWarning;
    exports.Alias = Alias.Alias;
    exports.isAlias = identity.isAlias;
    exports.isCollection = identity.isCollection;
    exports.isDocument = identity.isDocument;
    exports.isMap = identity.isMap;
    exports.isNode = identity.isNode;
    exports.isPair = identity.isPair;
    exports.isScalar = identity.isScalar;
    exports.isSeq = identity.isSeq;
    exports.Pair = Pair.Pair;
    exports.Scalar = Scalar.Scalar;
    exports.YAMLMap = YAMLMap2.YAMLMap;
    exports.YAMLSeq = YAMLSeq.YAMLSeq;
    exports.CST = cst;
    exports.Lexer = lexer.Lexer;
    exports.LineCounter = lineCounter.LineCounter;
    exports.Parser = parser.Parser;
    exports.parse = publicApi.parse;
    exports.parseAllDocuments = publicApi.parseAllDocuments;
    exports.parseDocument = publicApi.parseDocument;
    exports.stringify = publicApi.stringify;
    exports.visit = visit2.visit;
    exports.visitAsync = visit2.visitAsync;
  }
});

// scripts/bundle.ts
var bundle_exports = {};
__export(bundle_exports, {
  bundleCli: () => bundleCli,
  bundleEntryPoints: () => bundleEntryPoints
});
import { copyFileSync, mkdirSync as mkdirSync2 } from "node:fs";
import { createRequire } from "node:module";
import path11 from "node:path";
function loadEsbuild() {
  return load("esbuild");
}
function dependenciesDir() {
  return path11.dirname(path11.dirname(load.resolve("yaml/package.json")));
}
function bundleOptions(logLevel) {
  return {
    bundle: true,
    format: "esm",
    platform: "node",
    target: NODE_TARGET,
    nodePaths: [dependenciesDir()],
    banner: { js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);" },
    logLevel
  };
}
function bundleEntryPoints({ coreDir, outDir, logLevel = "silent" }) {
  const { buildSync, formatMessagesSync } = loadEsbuild();
  const sourcesDir = path11.join(coreDir, SCRIPTS_DIR);
  mkdirSync2(outDir, { recursive: true });
  const result = buildSync({
    ...bundleOptions(logLevel),
    entryPoints: ENTRY_POINTS.map((entry) => path11.join(sourcesDir, entry)),
    outdir: outDir,
    entryNames: "[name]",
    outExtension: { ".js": ".mjs" }
  });
  for (const file of DATA_FILES) copyFileSync(path11.join(sourcesDir, file), path11.join(outDir, file));
  return formatMessagesSync(result.warnings, { kind: "warning" });
}
function bundleCli({ packageDir, outFile }) {
  loadEsbuild().buildSync({
    ...bundleOptions("warning"),
    absWorkingDir: packageDir,
    entryPoints: [path11.join(packageDir, CLI_ENTRY_POINT)],
    outfile: outFile,
    external: ["esbuild"]
  });
}
var ENTRY_POINTS, CLI_ENTRY_POINT, DATA_FILES, SCRIPTS_DIR, NODE_TARGET, load;
var init_bundle = __esm({
  "scripts/bundle.ts"() {
    "use strict";
    ENTRY_POINTS = [
      "build.mjs",
      "check.mjs",
      "context/ctx.mjs",
      "run-metrics.mjs",
      "watch-run.ts",
      "review-consolidate.ts",
      "otel-receiver.mjs",
      "diff-size.mjs",
      "run-state.ts",
      "orchestrate.ts"
    ];
    CLI_ENTRY_POINT = "bin/agent-factory.ts";
    DATA_FILES = ["model-prices.json"];
    SCRIPTS_DIR = "scripts";
    NODE_TARGET = "node22";
    load = createRequire(import.meta.url);
  }
});

// bin/agent-factory.ts
import { spawnSync as spawnSync4 } from "node:child_process";
import { realpathSync } from "node:fs";
import { pathToFileURL as pathToFileURL2 } from "node:url";

// hooks/lib/project-root.mjs
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
var GIT_ROOT_TIMEOUT_MS = 2e3;
function gitTopLevel(cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  try {
    const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_ROOT_TIMEOUT_MS
    }).trim();
    return root || cwd;
  } catch {
    return cwd;
  }
}
var isNonEmptyString = (value) => typeof value === "string" && value !== "";
function repositoryRoot(cwd) {
  return gitTopLevel(resolve(isNonEmptyString(cwd) ? cwd : process.cwd()));
}

// bin/arguments.ts
import { parseArgs } from "node:util";
var COMMANDS = ["init", "update", "build", "check"];
var USAGE = `usage: agent-factory <${COMMANDS.join("|")}> [--from <dir>] [<tag>]`;
var LOCAL_VERSION = "local";
function parseArguments(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { from: { type: "string" } }
  });
  const [command, tag] = positionals;
  if (command === void 0 || !COMMANDS.includes(command)) throw new Error(`unknown command ${command ?? "(none)"}; ${USAGE}`);
  return { command, from: values.from, version: tag };
}
function resolveVersion(from, version, packaged) {
  return version ?? (from === void 0 ? packaged() : LOCAL_VERSION);
}

// scripts/build.mjs
var import_yaml2 = __toESM(require_dist(), 1);
import { createHash } from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// scripts/project-binding.mjs
var import_yaml = __toESM(require_dist(), 1);
import fs from "node:fs";
import path from "node:path";

// scripts/binding-text-reader.mjs
var PROJECT_BINDING_FILE = "harness/project.yaml";

// scripts/project-binding.mjs
var HARNESS_ENVIRONMENT_ID = "harness";
var HARNESS_ENVIRONMENT_PATHS = ["harness/", "agent-factory/", ".agent-factory/", ".agents/skills/", ".claude/routines/"];
var TOML_BREAKING_SEQUENCE = "'''";
var PROJECT_TOKEN = /\{\{project:([^}]*)\}\}/g;
var PROJECT_BLOCK_LINE = /^\{\{project-block:(.*)\}\}$/;
var PROJECT_IF_LINE = /^(\s*)\{\{project-if:([^}]*)\}\} (.*)$/;
var PROJECT_UNLESS_LINE = /^(\s*)\{\{project-unless:([^}]*)\}\} (.*)$/;
var PROJECT_SLOT_TOKEN = /\{\{project-slot:([a-z0-9-]+)\}\}/g;
var PROJECT_SLOT_LINE = /^\s*\{\{project-slot:([a-z0-9-]+)\}\}\s*$/;
var ANY_TOKEN = /\{\{[^{}]*\}\}/g;
var LIST_SEPARATOR = ", ";
var LITERAL_ENVIRONMENT_FIELDS = ["id", "label", "tasks_rank"];
var LITERAL_TELEMETRY_FIELDS = ["receiver_id", "events_log"];
var LITERAL_ONLY_PROBLEM = "must be a literal value, not a {{project:\u2026}} reference: a dependency-free reader reads it";
var STRING = { type: "string" };
var NUMBER = { type: "number" };
var BOOLEAN = { type: "boolean" };
var OBJECT = { type: "object" };
var STRINGS = { type: "list", of: STRING };
var RULE_APP_RANK = { type: "rule-app-rank" };
function shape(fields) {
  return { type: "object", fields };
}
function listOf(of, idKey) {
  return { type: "list", of, idKey };
}
function strictShape(fields) {
  return { type: "object", fields, strict: true };
}
function optional(schema) {
  return { ...schema, optional: true };
}
var ENVIRONMENT_SCHEMA = strictShape({
  id: STRING,
  label: STRING,
  tasks_rank: NUMBER,
  explore_signal: STRING,
  paths: STRINGS,
  docs: shape({ path: STRING, read_in_full: STRINGS, conventions: STRING }),
  skills: listOf(shape({ topic: STRING, names: STRINGS })),
  test_command: STRING,
  checks: optional(STRINGS),
  batch: shape({ green_batches: STRING, strategy: STRING, parallel: STRING }),
  rules_app: RULE_APP_RANK,
  security_review: BOOLEAN,
  domain_design_paths: STRINGS,
  domain_design_skills: STRINGS,
  ui: optional(shape({ source: STRING })),
  tests: OBJECT
});
var VERIFICATION_SCHEMA = shape({
  package_typecheck: STRING,
  dist_packages: STRINGS,
  dist_build: optional(STRING),
  harness_build: optional(STRING),
  harness_check: optional(STRING),
  harness_test: optional(STRING),
  harness: optional(STRING)
});
var TEST_KIND_SCHEMA = shape({
  id: STRING,
  environment: STRING,
  files: STRINGS,
  skill: STRING,
  run: STRING,
  dir: optional(STRING),
  before: optional(STRINGS),
  checks: optional(STRINGS),
  captures: BOOLEAN,
  in_session: BOOLEAN
});
var TESTS_SCHEMA = strictShape({
  unit: shape({ files: STRINGS, run_file: STRING }),
  support: STRINGS,
  ui_evidence_dir: STRING,
  services_check: optional(STRING),
  kinds: listOf(TEST_KIND_SCHEMA, "id"),
  verification: VERIFICATION_SCHEMA
});
var MIGRATIONS_SCHEMA = shape({
  tool: STRING,
  folder: STRING,
  migration_file: STRING,
  lock_file: STRING,
  applied_table: STRING,
  schema: STRING,
  seed: STRING,
  codec: STRING,
  codec_skill: STRING,
  migrate_command: STRING,
  skill: STRING,
  rollback_runbook: STRING,
  rollback_runbook_url: STRING
});
var HOOKS_BINDING_SCHEMA = optional(
  strictShape({
    session_start: optional(STRINGS),
    stop: optional(STRINGS),
    global: optional(STRINGS),
    roles: optional({ type: "map", of: STRINGS })
  })
);
var BINDING_SCHEMA = shape({
  hooks: HOOKS_BINDING_SCHEMA,
  harness: optional(shape({ docs: shape({ path: STRING, read_in_full: STRINGS }) })),
  product: shape({ name: STRING, description: STRING, agents_title: STRING, per_developer_connectors: STRINGS }),
  toolchain: shape({ package_manager: STRING, unit_test_runner: STRING }),
  environments: listOf(ENVIRONMENT_SCHEMA, "id"),
  test_commands: listOf(shape({ label: STRING, command: STRING })),
  tests: TESTS_SCHEMA,
  migrations: MIGRATIONS_SCHEMA,
  ci: shape({ forge: STRING, forge_connector: STRING }),
  permissions: optional(shape({ deny: optional({ type: "list", of: { type: "string", nonEmpty: true } }) })),
  graph: optional(
    strictShape({
      setup: optional(STRING),
      install: optional(STRING),
      install_fallback: optional(STRING),
      covers: optional(STRING)
    })
  ),
  conventions: STRINGS,
  code_roots: STRINGS,
  role_skills: { type: "map", of: STRINGS, optional: true },
  role_batch_skills: { type: "map", of: { type: "map", of: STRINGS }, optional: true },
  tracker: shape({
    name: STRING,
    issue_prefix: STRING,
    connector: STRING,
    project: { ...STRING, optional: true },
    read: STRING,
    children: STRING,
    find: STRING,
    set_state: STRING,
    create: STRING
  }),
  reports: shape({ templates: shape({ doubt: STRING }) }),
  telemetry: shape({ receiver_id: STRING, events_log: STRING })
});
var RETIRED_KEYS = [
  { key: "environments[].scoped_checks", renamedTo: "checks" },
  { key: "environments[].ui.evidence", hint: "removed: declare UI-evidence runs as a `tests.kinds` entry with `captures: true`", decide: true },
  { key: "tests.red", hint: "removed: declare the project's test runs in `tests.kinds`", decide: true },
  { key: "tests.close", hint: "removed: declare the project's test runs in `tests.kinds`", decide: true },
  { key: "tests.verification.backend_unit", hint: "removed: declare the run in `tests.kinds` or the environment's `checks`", decide: true },
  { key: "tests.verification.web_unit", hint: "removed: declare the run in `tests.kinds` or the environment's `checks`", decide: true },
  { key: "tests.verification.shared", hint: "removed: declare the run in `tests.kinds` or the environment's `checks`", decide: true },
  { key: "tests.verification.web_typecheck_lint", hint: "removed: declare the run in `tests.kinds` or the environment's `checks`", decide: true },
  { key: "tests.verification.unit_file_run", renamedTo: "tests.unit.run_file" },
  { key: "tests.verification.stub_search_roots", hint: "removed: delete it" },
  { key: "tests.verification.root_typecheck", hint: "removed: delete it" },
  { key: "tests.verification.package_filter_aliases", hint: "removed: delete it" },
  { key: "tests.verification.unit_project_alias", hint: "removed: delete it" },
  { key: "graph.unpack", renamedTo: "graph.setup" },
  { key: "graph.branch", hint: "removed: `graph.setup` says how to obtain the graph" },
  { key: "graph.local", hint: "removed: `graph.setup` says how to obtain the graph" },
  { key: "ci.watch_runner", hint: "removed: the core runs its own watcher" }
];
var RETIRED_DEFAULTS = [
  {
    key: "reports.texts.review_approved",
    previous: ["Approved by the panel at <sha> (<n> rounds). Commits after <sha> were not reviewed by the panel."]
  },
  {
    key: "reports.templates.follow_up",
    previous: [
      [
        "### N. <short title> (<report and finding, or file:line and evidence>)",
        "What: 1\u20132 lines and a concrete example.",
        "Why not here: <the hard signal that applies>.",
        "Options (best first):",
        "  a) <option> \u2014 Recommended. Size <S/M/L>.",
        "  b) <option>. Size <\u2026>.",
        'Decide: answer "implement follow-up N" to do it in this PR, "create the issue" to open it or "do nothing" to drop it; without an answer nothing is created.'
      ].join("\n")
    ]
  },
  {
    key: "reports.templates.rollback",
    previous: ["**Level: none** \u2014 the fixture has no migrations\n\nRollback procedure: revert the commit."]
  }
];
var UNKNOWN_KEY_HINTS = Object.fromEntries(
  RETIRED_KEYS.map((retired) => [retired.key, retired.renamedTo === void 0 ? retired.hint : `renamed to \`${retired.renamedTo}\``])
);
function retiredKeyHint(key) {
  return UNKNOWN_KEY_HINTS[key];
}
var MISSING_KEY_HINTS = {
  "environments[].ui.source": "the environment's UI source folder, e.g. `apps/web/src`; an environment with no UI drops `ui`",
  "reports.templates.doubt": "add reports.templates.doubt; see the template project.yaml"
};
var HARNESS_DOCS_FIX = "add harness.docs (path: .agent-factory/core/, read_in_full: [README.md]) to harness/project.yaml; `agent-factory update` adds it when the harness section is missing";
var TYPE_NAMES = {
  string: "a string",
  number: "a number",
  boolean: "a boolean",
  object: "a mapping",
  list: "a list",
  map: "a mapping",
  "rule-app-rank": "false or a non-negative integer (the rule-app rank)"
};
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function hasType(value, type) {
  if (type === "list") return Array.isArray(value);
  if (type === "object" || type === "map") return isPlainObject(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "rule-app-rank") return value === false || Number.isInteger(value) && value >= 0;
  return typeof value === type;
}
function bindingError(keyPath, problem) {
  return new Error(`${PROJECT_BINDING_FILE}: ${keyPath} ${problem}`);
}
function childPath(parent, key) {
  return parent === "" ? key : `${parent}.${key}`;
}
function itemPath(parent, item, index, idKey) {
  const id = idKey !== void 0 && isPlainObject(item) && typeof item[idKey] === "string" ? item[idKey] : String(index);
  return `${parent}[${id}]`;
}
function unknownKeyProblem(keyPath) {
  const hint = UNKNOWN_KEY_HINTS[keyPath.replace(/\[[^\]]*\]/g, "[]")];
  return hint === void 0 ? "is not a known key" : `is not a known key \u2014 ${hint}`;
}
function missingKeyProblem(keyPath) {
  const hint = MISSING_KEY_HINTS[keyPath.replace(/\[[^\]]*\]/g, "[]")];
  return hint === void 0 ? "is missing" : `is missing \u2014 ${hint}`;
}
function validateAgainst(value, schema, keyPath, problems, inheritedStrict = false) {
  if (!hasType(value, schema.type)) {
    problems.push(bindingError(keyPath, `must be ${TYPE_NAMES[schema.type]}`).message);
    return;
  }
  if (schema.nonEmpty === true && value.trim() === "") {
    problems.push(bindingError(keyPath, "must not be empty").message);
    return;
  }
  const strict = inheritedStrict || schema.strict === true;
  if (schema.fields !== void 0) {
    if (strict) {
      const unknownKeys = Object.keys(value).filter((key) => !Object.hasOwn(schema.fields, key)).sort();
      for (const key of unknownKeys) {
        const unknownPath = childPath(keyPath, key);
        problems.push(bindingError(unknownPath, unknownKeyProblem(unknownPath)).message);
      }
    }
    for (const [key, fieldSchema] of Object.entries(schema.fields)) {
      const fieldPath = childPath(keyPath, key);
      if (!(key in value)) {
        if (fieldSchema.optional !== true) problems.push(bindingError(fieldPath, missingKeyProblem(fieldPath)).message);
        continue;
      }
      validateAgainst(value[key], fieldSchema, fieldPath, problems, strict);
    }
  }
  if (schema.of !== void 0 && schema.type === "map") {
    for (const [key, item] of Object.entries(value)) validateAgainst(item, schema.of, childPath(keyPath, key), problems, strict);
  } else if (schema.of !== void 0) {
    value.forEach((item, index) => {
      validateAgainst(item, schema.of, itemPath(keyPath, item, index, schema.idKey), problems, strict);
    });
  }
}
function assertNoTomlBreakingValue(value, keyPath) {
  if (typeof value === "string") {
    if (value.includes(TOML_BREAKING_SEQUENCE)) {
      throw bindingError(keyPath, `contains ${TOML_BREAKING_SEQUENCE}, which would break a Codex TOML output`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      assertNoTomlBreakingValue(item, itemPath(keyPath, item, index, "id"));
    });
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) assertNoTomlBreakingValue(child, childPath(keyPath, key));
  }
}
function validateProjectBinding(binding) {
  if (!isPlainObject(binding)) throw bindingError("the binding", "must be a mapping");
  const problems = [];
  validateAgainst(binding, BINDING_SCHEMA, "", problems);
  const fixes = [];
  if (binding.tests?.verification?.harness !== void 0 && binding.harness === void 0) {
    problems.push(bindingError("harness.docs", "is missing, required when tests.verification.harness is set").message);
    fixes.push(HARNESS_DOCS_FIX);
  }
  if (problems.length > 0) {
    const error = new Error(problems.join("\n"));
    if (fixes.length > 0) error.fix = fixes.join("\n");
    throw error;
  }
  assertNoTomlBreakingValue(binding, "");
}
function holdsReference(value) {
  return typeof value === "string" && new RegExp(PROJECT_TOKEN.source).test(value);
}
function assertLiteralValues(binding) {
  const literalValues = [
    ...(Array.isArray(binding?.environments) ? binding.environments : []).flatMap(
      (environment, index) => LITERAL_ENVIRONMENT_FIELDS.map((field) => [`${itemPath("environments", environment, index, "id")}.${field}`, environment?.[field]])
    ),
    ...(Array.isArray(binding?.environments) ? binding.environments : []).flatMap(
      (environment, index) => (Array.isArray(environment?.paths) ? environment.paths : []).map((value, pathIndex) => [
        `${itemPath("environments", environment, index, "id")}.paths[${pathIndex}]`,
        value
      ])
    ),
    ...LITERAL_TELEMETRY_FIELDS.map((field) => [`telemetry.${field}`, binding?.telemetry?.[field]])
  ];
  for (const [keyPath, value] of literalValues) {
    if (holdsReference(value)) throw bindingError(keyPath, LITERAL_ONLY_PROBLEM);
  }
}
function resolveBindingReferences(binding) {
  const chain = [];
  const resolveText = (text2, keyPath) => text2.replace(PROJECT_TOKEN, (token, dottedKey) => {
    if (chain.includes(dottedKey)) throw bindingError(keyPath, `references ${token} in a cycle: ${[...chain, dottedKey].join(" \u2192 ")}`);
    let target;
    try {
      target = resolveProjectKey(binding, dottedKey);
    } catch (error) {
      throw bindingError(keyPath, `cannot resolve ${token}: ${error.message}`);
    }
    chain.push(dottedKey);
    const resolved = resolveText(target, dottedKey);
    chain.pop();
    return resolved;
  });
  const resolveValue = (value, keyPath) => {
    if (typeof value === "string") return resolveText(value, keyPath);
    if (Array.isArray(value)) return value.map((item, index) => resolveValue(item, itemPath(keyPath, item, index, "id")));
    if (isPlainObject(value))
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolveValue(child, childPath(keyPath, key))]));
    return value;
  };
  return resolveValue(binding, "");
}
function parseProjectBinding(text2) {
  const raw = (0, import_yaml.parse)(text2);
  if (!isPlainObject(raw)) throw bindingError("the binding", "must be a mapping");
  assertLiteralValues(raw);
  const binding = resolveBindingReferences(raw);
  validateProjectBinding(binding);
  return binding;
}
function harnessCommandWithoutTest({ harness, harness_test: test }) {
  const suffix = ` && ${test}`;
  return test !== void 0 && harness?.endsWith(suffix) ? harness.slice(0, -suffix.length) : void 0;
}
function loadProjectBinding(repoRoot) {
  const file = path.join(repoRoot, PROJECT_BINDING_FILE);
  if (!fs.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
  const text2 = fs.readFileSync(file, "utf8");
  try {
    (0, import_yaml.parse)(text2);
  } catch (error) {
    throw new Error(`${PROJECT_BINDING_FILE}: ${error.message}`);
  }
  return parseProjectBinding(text2);
}
function addMissingDefaults(doc, defaultsMap, parentPath, changes) {
  for (const pair of defaultsMap.items) {
    const keyPath = [...parentPath, String(pair.key.value ?? pair.key)];
    if (!doc.hasIn(keyPath)) {
      doc.setIn(keyPath, pair.value);
      changes.push(`added ${keyPath.join(".")}`);
    } else if ((0, import_yaml.isMap)(pair.value) && (0, import_yaml.isMap)(doc.getIn(keyPath, true))) {
      addMissingDefaults(doc, pair.value, keyPath, changes);
    }
  }
}
function findRetiredKey(doc, segments) {
  const found = [];
  const walk = (node, rest, nodePath, labels) => {
    if (!(0, import_yaml.isMap)(node)) return;
    const [segment, ...tail] = rest;
    const isList = segment.endsWith("[]");
    const name = isList ? segment.slice(0, -2) : segment;
    if (!node.has(name)) return;
    const child = node.get(name, true);
    const childPath2 = [...nodePath, name];
    if (isList) {
      if (!(0, import_yaml.isSeq)(child)) return;
      child.items.forEach((item, index) => {
        const id = (0, import_yaml.isMap)(item) ? item.get("id") : void 0;
        walk(item, tail, [...childPath2, index], [...labels, `${name}[${id ?? index}]`]);
      });
      return;
    }
    if (tail.length === 0) found.push({ path: childPath2, holderPath: nodePath, label: [...labels, name].join(".") });
    else walk(child, tail, childPath2, [...labels, name]);
  };
  walk(doc.contents, segments, [], []);
  return found;
}
function rewriteReferences(doc, replacementFor, changes) {
  const walk = (node, location) => {
    if ((0, import_yaml.isScalar)(node)) {
      if (typeof node.value !== "string") return;
      const value = node.value.replace(PROJECT_TOKEN, (token, dottedKey) => {
        const replacement = replacementFor(dottedKey, location);
        if (replacement === void 0) return token;
        changes.push(`rewrote ${location}: ${token} -> ${replacement}`);
        return replacement;
      });
      if (value !== node.value) node.value = value;
    } else if ((0, import_yaml.isMap)(node)) {
      for (const pair of node.items) walk(pair.value, location === "" ? String(pair.key.value) : `${location}.${pair.key.value}`);
    } else if ((0, import_yaml.isSeq)(node)) {
      node.items.forEach((item, index) => {
        walk(item, `${location}[${((0, import_yaml.isMap)(item) ? item.get("id") : void 0) ?? index}]`);
      });
    }
  };
  walk(doc.contents, "");
}
function dottedLabel(label) {
  return label.replace(/\[([^\]]*)\]/g, ".$1");
}
function applyRetiredKeys(doc, changes) {
  let modified = false;
  for (const retired of RETIRED_KEYS) {
    for (const { path: oldPath, holderPath, label } of findRetiredKey(doc, retired.key.split("."))) {
      const oldKey = dottedLabel(label);
      if (retired.renamedTo === void 0) {
        const before = doc.toJS();
        rewriteReferences(
          doc,
          (dottedKey) => {
            if (dottedKey !== oldKey) return void 0;
            try {
              return resolveProjectKey(before, dottedKey);
            } catch {
              return void 0;
            }
          },
          changes
        );
        doc.deleteIn(oldPath);
        const decideNote = retired.decide === true ? ` \u2014 to decide: ${retired.hint.replace(/^removed: /, "")}` : "";
        changes.push(`removed ${label}${decideNote}`);
        modified = true;
        continue;
      }
      const base = retired.key.includes("[]") ? holderPath : [];
      const newPath = [...base, ...retired.renamedTo.split(".")];
      const newKey = [...oldKey.split(".").slice(0, base.length === 0 ? 0 : -1), retired.renamedTo].join(".");
      if (doc.hasIn(newPath)) {
        const oldNode = doc.getIn(oldPath, true);
        const oldValue = (0, import_yaml.isScalar)(oldNode) ? oldNode.value : oldNode?.toJSON?.();
        doc.deleteIn(oldPath);
        changes.push(`removed ${label} (${retired.renamedTo} already set; its value was ${JSON.stringify(oldValue)})`);
        rewriteReferences(
          doc,
          (dottedKey, location) => {
            if (dottedKey !== oldKey) return void 0;
            if (dottedLabel(location) === newKey && typeof oldValue === "string") return oldValue;
            return `{{project:${newKey}}}`;
          },
          changes
        );
        modified = true;
        continue;
      }
      doc.setIn(newPath, doc.getIn(oldPath, true));
      doc.deleteIn(oldPath);
      changes.push(`renamed ${label} -> ${retired.renamedTo}`);
      rewriteReferences(doc, (dottedKey) => dottedKey === oldKey ? `{{project:${newKey}}}` : void 0, changes);
      modified = true;
    }
  }
  const graph = doc.get("graph", true);
  if ((0, import_yaml.isMap)(graph)) {
    for (const key of graph.items.map((pair) => String((0, import_yaml.isScalar)(pair.key) ? pair.key.value : pair.key))) {
      const value = graph.get(key);
      if (value !== "none") continue;
      rewriteReferences(doc, (dottedKey) => dottedKey === `graph.${key}` ? value : void 0, changes);
      graph.delete(key);
      changes.push(`removed graph.${key} (none)`);
      modified = true;
    }
    if (!graph.has("setup") && !graph.has("install")) {
      for (const pair of graph.items) {
        const key = String((0, import_yaml.isScalar)(pair.key) ? pair.key.value : pair.key);
        const value = graph.get(key);
        rewriteReferences(doc, (dottedKey) => dottedKey === `graph.${key}` ? value : void 0, changes);
      }
      doc.delete("graph");
      changes.push("removed graph (no setup or install)");
      modified = true;
    }
  }
  const environments = doc.get("environments", true);
  if ((0, import_yaml.isSeq)(environments)) {
    environments.items.forEach((environment, index) => {
      const ui = (0, import_yaml.isMap)(environment) ? environment.get("ui", true) : void 0;
      if ((0, import_yaml.isMap)(ui) && ui.items.length === 0) {
        environment.delete("ui");
        changes.push(`removed environments[${environment.get("id") ?? index}].ui`);
        modified = true;
      }
    });
  }
  return modified;
}
var RETIRED_ROLES = ["implementer", "test-writer"];
var MERGED_ROLE = "developer";
var RENAMED_ROLE = { from: "leader", to: "orchestrator" };
var ROLE_SECTIONS = [
  { path: ["role_skills"], batches: false },
  { path: ["role_batch_skills"], batches: true },
  { path: ["hooks", "roles"], batches: false }
];
var mergedList = (first, second) => [.../* @__PURE__ */ new Set([...first, ...second])];
function mergedRole(current, incoming, batches) {
  if (!batches) return mergedList(current, incoming);
  const merged = { ...current };
  for (const [batch, list] of Object.entries(incoming)) merged[batch] = mergedList(merged[batch] ?? [], list);
  return merged;
}
function migrateRenamedRole(section, label, changes) {
  if (!section.has(RENAMED_ROLE.from)) return false;
  if (section.has(RENAMED_ROLE.to)) {
    const oldValue = section.get(RENAMED_ROLE.from, true)?.toJSON?.();
    section.delete(RENAMED_ROLE.from);
    changes.push(`removed ${label}.${RENAMED_ROLE.from} (${RENAMED_ROLE.to} already set; its value was ${JSON.stringify(oldValue)})`);
  } else {
    section.set(RENAMED_ROLE.to, section.get(RENAMED_ROLE.from));
    section.delete(RENAMED_ROLE.from);
    changes.push(`moved ${label}.${RENAMED_ROLE.from} -> ${label}.${RENAMED_ROLE.to}`);
  }
  return true;
}
function migrateRoleKeys(doc, changes) {
  let modified = false;
  for (const { path: sectionPath, batches } of ROLE_SECTIONS) {
    const section = doc.getIn(sectionPath);
    if (!(0, import_yaml.isMap)(section)) continue;
    const label = sectionPath.join(".");
    modified = migrateRenamedRole(section, label, changes) || modified;
    for (const retired of RETIRED_ROLES) {
      if (!section.has(retired)) continue;
      const incoming = section.get(retired)?.toJSON?.();
      const current = section.has(MERGED_ROLE) ? section.get(MERGED_ROLE)?.toJSON?.() : batches ? {} : [];
      const wellShaped = (value) => batches ? value !== null && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(Array.isArray) : Array.isArray(value);
      if (!wellShaped(incoming) || !wellShaped(current)) continue;
      section.set(MERGED_ROLE, doc.createNode(mergedRole(current, incoming, batches)));
      section.delete(retired);
      changes.push(`moved ${label}.${retired} -> ${label}.${MERGED_ROLE}`);
      modified = true;
    }
  }
  return modified;
}
function applyRetiredDefaults(doc, defaults, changes) {
  for (const { key, previous } of RETIRED_DEFAULTS) {
    const keyPath = key.split(".");
    const current = doc.getIn(keyPath);
    if (typeof current !== "string" || !previous.includes(current) || !defaults.hasIn(keyPath)) continue;
    doc.setIn(keyPath, defaults.getIn(keyPath, true));
    changes.push(`updated ${key} (previous default)`);
  }
}
function markReportsToTranslate(doc, changes, from) {
  const language = doc.getIn(["reports", "language"]);
  if (typeof language !== "string" || language === "en") return;
  const languageName = doc.getIn(["reports", "language_name"]) ?? language;
  for (let index = from; index < changes.length; index++) {
    if (/^(added reports\.|updated reports\.)/.test(changes[index])) changes[index] += ` \u2014 to decide: translate it to ${languageName}`;
  }
}
function addLintConfig(doc, lintConfig, changes) {
  if (lintConfig === void 0 || !(0, import_yaml.isMap)(doc.get("ci")) || doc.hasIn(["ci", "lint_config"])) return false;
  doc.setIn(["ci", "lint_config"], lintConfig.length === 0 ? "none" : lintConfig);
  changes.push("added ci.lint_config");
  return true;
}
function migrateBindingText(bindingText, defaultsText, lintConfig) {
  const doc = (0, import_yaml.parseDocument)(bindingText);
  if (doc.errors.length > 0) return { text: bindingText, changes: [] };
  const changes = [];
  let modified = applyRetiredKeys(doc, changes);
  modified = migrateRoleKeys(doc, changes) || modified;
  const defaults = (0, import_yaml.parseDocument)(defaultsText);
  if (doc.contents === null) doc.contents = new import_yaml.YAMLMap();
  modified = addLintConfig(doc, lintConfig, changes) || modified;
  if ((0, import_yaml.isMap)(doc.contents) && (0, import_yaml.isMap)(defaults.contents)) {
    const before = changes.length;
    applyRetiredDefaults(doc, defaults, changes);
    addMissingDefaults(doc, defaults.contents, [], changes);
    markReportsToTranslate(doc, changes, before);
    modified ||= changes.length > before;
  }
  if ((0, import_yaml.isMap)(doc.contents) && doc.hasIn(["tests", "verification", "harness"]) && !doc.has("harness")) {
    doc.set("harness", { docs: { path: ".agent-factory/core/", read_in_full: ["README.md"] } });
    changes.push("added harness.docs");
    modified = true;
  }
  return { text: modified ? doc.toString({ lineWidth: 0 }) : bindingText, changes };
}
function migrateProjectBinding(projectRoot, defaultsFile, lintConfig) {
  const file = path.join(projectRoot, PROJECT_BINDING_FILE);
  const original = fs.readFileSync(file, "utf8");
  const { text: text2, changes } = migrateBindingText(original, fs.readFileSync(defaultsFile, "utf8"), lintConfig);
  if (text2 !== original) fs.writeFileSync(file, text2);
  return changes;
}
var RENAMED_SLOTS = [
  ["leader.md", "orchestrator.md"],
  ["leader-plan.md", "orchestrator-plan.md"]
];
var SLOTS_DIR = "harness/slots";
var PREVIOUS_DIR = ".agent-factory/previous";
function setAsidePath(projectRoot, relative) {
  const target = path.join(projectRoot, PREVIOUS_DIR, relative);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(path.join(projectRoot, relative), target, { recursive: true });
  fs.rmSync(path.join(projectRoot, relative), { recursive: true, force: true });
  return `${relative} -> ${PREVIOUS_DIR}/${relative}`;
}
function migrateRenamedSlots(projectRoot) {
  const lines = [];
  for (const [oldName, newName] of RENAMED_SLOTS) {
    const oldRelative = `${SLOTS_DIR}/${oldName}`;
    if (!fs.existsSync(path.join(projectRoot, oldRelative))) continue;
    const newRelative = `${SLOTS_DIR}/${newName}`;
    if (fs.existsSync(path.join(projectRoot, newRelative))) {
      lines.push(setAsidePath(projectRoot, oldRelative));
    } else {
      fs.renameSync(path.join(projectRoot, oldRelative), path.join(projectRoot, newRelative));
      lines.push(`${oldRelative} -> ${newRelative}`);
    }
  }
  return lines;
}
function dropDeclaredHooks(projectRoot, names) {
  const file = path.join(projectRoot, PROJECT_BINDING_FILE);
  if (!fs.existsSync(file)) return [];
  const doc = (0, import_yaml.parseDocument)(fs.readFileSync(file, "utf8"));
  if (doc.errors.length > 0) return [];
  const roles = doc.getIn(["hooks", "roles"]);
  const lists = [
    ["hooks", "global"],
    ["hooks", "session_start"],
    ["hooks", "stop"],
    ...(0, import_yaml.isMap)(roles) ? roles.items.map((pair) => ["hooks", "roles", String(pair.key)]) : []
  ];
  const dropped = /* @__PURE__ */ new Set();
  for (const list of lists) {
    const items = doc.getIn(list);
    if (!(0, import_yaml.isSeq)(items)) continue;
    const kept = items.items.filter((item) => {
      const name = String((0, import_yaml.isScalar)(item) ? item.value : item).trim().split(/\s+/)[0];
      if (!names.includes(name)) return true;
      dropped.add(name);
      return false;
    });
    if (kept.length !== items.items.length) items.items = kept;
  }
  if (dropped.size > 0) fs.writeFileSync(file, String(doc));
  return [...dropped];
}
function environmentsByTasksRank(binding) {
  return [...binding.environments].sort((first, second) => first.tasks_rank - second.tasks_rank);
}
function isScalar(value) {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
function isEntryList(value) {
  return Array.isArray(value) && value.every((item) => isPlainObject(item) && typeof item.id === "string");
}
function childOf(value, segment) {
  if (isPlainObject(value) && segment in value) return { found: true, child: value[segment] };
  if (isEntryList(value)) {
    const entry = value.find((item) => item.id === segment);
    if (entry !== void 0) return { found: true, child: entry };
  }
  return { found: false };
}
var MissingProjectKeyError = class extends Error {
  constructor(key) {
    super(`unknown project key "${key}"`);
    this.key = key;
  }
};
function resolveProjectKey(binding, dottedKey) {
  let value = binding;
  for (const segment of dottedKey.split(".")) {
    const step = childOf(value, segment);
    if (!step.found) throw new MissingProjectKeyError(dottedKey);
    value = step.child;
  }
  if (isScalar(value)) return String(value);
  if (Array.isArray(value) && value.every(isScalar)) return value.map(String).join(LIST_SEPARATOR);
  throw new Error(`project key "${dottedKey}" is not a scalar or a list of scalars`);
}
function renderProjectTokens(text2, binding, file) {
  return text2.replace(PROJECT_TOKEN, (token, dottedKey) => {
    let resolved;
    try {
      resolved = resolveProjectKey(binding, dottedKey);
    } catch (error) {
      throw new Error(`${file}: cannot resolve ${token}: ${error.message}`);
    }
    if (resolved === "none") throw new Error(`${file}: {{project:${dottedKey}}} is none here: guard the line with {{project-if:${dottedKey}}}`);
    return resolved;
  });
}
function leadingWhitespace(line) {
  return line.slice(0, line.length - line.trimStart().length);
}
function indentBlock(block2, indent) {
  if (indent === "") return block2;
  return block2.split("\n").map((line) => line === "" ? "" : `${indent}${line}`).join("\n");
}
function schemaAllowsPath(schema, segments) {
  return segments.every((segment) => {
    if (schema.fields !== void 0) {
      if (!Object.hasOwn(schema.fields, segment)) return false;
      schema = schema.fields[segment];
      return true;
    }
    if (schema.of !== void 0) {
      schema = schema.of;
      return true;
    }
    return schema.type === "object";
  });
}
function isNonEmpty(value) {
  if (typeof value === "string" || Array.isArray(value)) return value.length > 0;
  if (isPlainObject(value)) return Object.keys(value).length > 0;
  return true;
}
function projectKeyIsFilled(binding, dottedKey, file, tokenName) {
  let value = binding;
  for (const segment of dottedKey.split(".")) {
    const step = childOf(value, segment);
    if (!step.found) {
      if (!schemaAllowsPath(BINDING_SCHEMA, dottedKey.split("."))) {
        const hint = retiredKeyHint(dottedKey);
        throw new Error(`${file}: unknown project key {{${tokenName}:${dottedKey}}}${hint === void 0 ? "" : ` (${hint})`}`);
      }
      return false;
    }
    value = step.child;
  }
  return value !== "none" && isNonEmpty(value);
}
function renderProjectBlocks(text2, binding, blockRenderers, file) {
  return text2.split("\n").flatMap((line) => {
    const conditional = line.match(PROJECT_IF_LINE);
    if (conditional !== null) {
      const [, indent, dottedKey, rest] = conditional;
      return projectKeyIsFilled(binding, dottedKey, file, "project-if") ? [`${indent}${rest}`] : [];
    }
    const negated = line.match(PROJECT_UNLESS_LINE);
    if (negated !== null) {
      const [, indent, dottedKey, rest] = negated;
      return projectKeyIsFilled(binding, dottedKey, file, "project-unless") ? [] : [`${indent}${rest}`];
    }
    const match = line.trim().match(PROJECT_BLOCK_LINE);
    if (match === null) return [line];
    const name = match[1];
    if (!Object.hasOwn(blockRenderers, name)) throw new Error(`${file}: unknown project block {{project-block:${name}}}`);
    return [indentBlock(blockRenderers[name](binding), leadingWhitespace(line))];
  }).join("\n");
}
function missingKeyOf(read, token, file) {
  try {
    read();
    return [];
  } catch (error) {
    if (error instanceof MissingProjectKeyError) return [error.key];
    throw new Error(`${file}: cannot resolve ${token}: ${error.message}`);
  }
}
function findMissingProjectKeys(text2, binding, file, blockRenderers = {}) {
  const lines = text2.split("\n").flatMap((line) => {
    const conditional = line.match(PROJECT_IF_LINE);
    if (conditional !== null) return projectKeyIsFilled(binding, conditional[2], file, "project-if") ? [conditional[3]] : [];
    const negated = line.match(PROJECT_UNLESS_LINE);
    if (negated !== null) return projectKeyIsFilled(binding, negated[2], file, "project-unless") ? [] : [negated[3]];
    return [line];
  });
  const tokenKeys = lines.flatMap((line) => [...line.matchAll(PROJECT_TOKEN)].map((match) => match[1]));
  const blockKeys = lines.flatMap((line) => {
    const name = line.trim().match(PROJECT_BLOCK_LINE)?.[1];
    return name !== void 0 && Object.hasOwn(blockRenderers, name) ? missingKeyOf(() => blockRenderers[name](binding), `{{project-block:${name}}}`, file) : [];
  });
  const keys = [...tokenKeys.flatMap((key) => missingKeyOf(() => resolveProjectKey(binding, key), `{{project:${key}}}`, file)), ...blockKeys];
  return [...new Set(keys)].map((key) => ({ file, key }));
}
function findUnresolvedTokens(text2) {
  return text2.match(ANY_TOKEN) ?? [];
}
function assertTokensResolved(text2, file) {
  const tokens = findUnresolvedTokens(text2);
  if (tokens.length > 0) throw new Error(`${file}: unresolved token(s) ${[...new Set(tokens)].join(", ")}`);
}
function readProjectSlot(slotsDir, name) {
  const file = path.join(slotsDir, `${name}.md`);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\s+$/, "") : "";
}
function renderProjectSlots(text2, slotsDir, renderSlot = (slot) => slot) {
  const read = (name) => {
    const slot = readProjectSlot(slotsDir, name);
    return slot === "" ? slot : renderSlot(slot, name);
  };
  return text2.split("\n").flatMap((line) => {
    const own = line.match(PROJECT_SLOT_LINE);
    if (own !== null) {
      const slot = read(own[1]);
      return slot === "" ? [] : [slot];
    }
    return [line.replace(PROJECT_SLOT_TOKEN, (_token, name) => read(name))];
  }).join("\n");
}

// scripts/build.mjs
var SCRIPT_DIR = path2.dirname(fileURLToPath(import.meta.url));
var CORE_DIR_NAME = "agent-factory";
var INSTALLED_CORE_DIR = ".agent-factory/core";
var CORE_MANIFEST_FILE = ".agent-factory/core.sha256";
var PROJECT_HOOKS_DIR = path2.join("harness", "hooks");
var PROJECT_SKILLS_DIR = path2.join(".agents", "skills");
var PROJECT_SLOTS_DIR = path2.join("harness", "slots");
var PROJECT_HOOK_PATH = "$CLAUDE_PROJECT_DIR/harness/hooks";
var PROJECT_HOOKS_ORIGIN = "harness/project.yaml \u203A hooks";
var HOOK_EXTENSION = ".sh";
function coreDirOf(repoRoot) {
  const installed = path2.join(repoRoot, INSTALLED_CORE_DIR);
  return fs2.existsSync(installed) ? installed : path2.join(repoRoot, CORE_DIR_NAME);
}
function markdownFilesIn(dir) {
  return fs2.existsSync(dir) ? readDirFiles(dir, "").filter((entry) => entry.path.endsWith(".md")) : [];
}
function coreTextDirectories(rolesDir, skillsDir, join = path2.join) {
  return [rolesDir, ...PROCESS_SKILLS.map((name) => join(skillsDir, name))];
}
function placeholderSources(repoRoot) {
  const coreDir = coreDirOf(repoRoot);
  const directories = [
    ...coreTextDirectories(path2.join(coreDir, "roles"), path2.join(coreDir, "skills")),
    path2.join(repoRoot, "harness", "rules"),
    path2.join(repoRoot, PROJECT_SLOTS_DIR)
  ];
  const instructions = path2.join(repoRoot, "harness", "instructions.md");
  const files = [
    ...directories.flatMap((dir) => markdownFilesIn(dir).map((entry) => path2.join(dir, entry.path))),
    ...fs2.existsSync(instructions) ? [instructions] : []
  ];
  return files.map((file) => ({ file: path2.relative(repoRoot, file).split(path2.sep).join("/"), text: fs2.readFileSync(file, "utf8") }));
}
function checkBindingPlaceholders(repoRoot, binding) {
  return placeholderSources(repoRoot).flatMap(({ file, text: text2 }) => findMissingProjectKeys(text2, binding, file, PROJECT_BLOCK_RENDERERS)).map(
    ({ file, key }) => retiredKeyHint(key) === void 0 ? `${file}: cannot resolve {{project:${key}}}: add \`${key}\` to harness/project.yaml, or guard the line with {{project-if:${key}}}` : `${file}: cannot resolve {{project:${key}}}: \`${key}\` is ${retiredKeyHint(key)}`
  );
}
function collisionError(kind, names) {
  return new Error(`${kind} name collision: ${names.join(", ")} exists in both the core and the project
Fix: rename the project ${kind}`);
}
function hookNamesIn(dir) {
  if (!fs2.existsSync(dir)) return [];
  return fs2.readdirSync(dir).filter((file) => file.endsWith(HOOK_EXTENSION)).map((file) => file.slice(0, -HOOK_EXTENSION.length));
}
function skillNamesIn(dir) {
  if (!fs2.existsSync(dir)) return [];
  return fs2.readdirSync(dir).filter((name) => fs2.existsSync(path2.join(dir, name, "SKILL.md")));
}
function sourceCollisions(repoRoot) {
  const coreDir = coreDirOf(repoRoot);
  const kinds = [
    { kind: "skill", coreNames: skillNamesIn(path2.join(coreDir, "skills")), projectDir: PROJECT_SKILLS_DIR, namesIn: skillNamesIn, suffix: "" },
    {
      kind: "hook",
      coreNames: hookNamesIn(path2.join(coreDir, "hooks")),
      projectDir: PROJECT_HOOKS_DIR,
      namesIn: hookNamesIn,
      suffix: HOOK_EXTENSION
    }
  ];
  return kinds.flatMap(
    ({ kind, coreNames, projectDir, namesIn, suffix }) => namesIn(path2.join(repoRoot, projectDir)).filter((name) => coreNames.includes(name)).map((name) => ({ kind, name, path: path2.join(projectDir, `${name}${suffix}`) }))
  );
}
function assertSourceRootsDisjoint(repoRoot) {
  const collisions = sourceCollisions(repoRoot);
  if (collisions.length === 0) return;
  const { kind } = collisions[0];
  throw collisionError(
    kind,
    collisions.filter((collision) => collision.kind === kind).map((collision) => collision.name)
  );
}
function readCoreHashes(projectRoot) {
  const entries = readDirFiles(path2.join(projectRoot, INSTALLED_CORE_DIR), "").map((entry) => [entry.path, createHash("sha256").update(entry.content).digest("hex")]).sort(([first], [second]) => first < second ? -1 : 1);
  return new Map(entries);
}
function writeCoreManifest(projectRoot) {
  const lines = [...readCoreHashes(projectRoot)].map(([file, hash]) => `${hash}  ${file}`);
  fs2.writeFileSync(path2.join(projectRoot, CORE_MANIFEST_FILE), `${lines.join("\n")}
`);
}
function skillRoots(repoRoot) {
  return [path2.join(coreDirOf(repoRoot), "skills"), path2.join(repoRoot, PROJECT_SKILLS_DIR)];
}
function findSkillDir(roots, name) {
  return [roots].flat().find((root) => fs2.existsSync(path2.join(root, name, "SKILL.md")));
}
function findSkillFile(repoRoot, name) {
  const root = findSkillDir(skillRoots(repoRoot), name);
  return root === void 0 ? path2.join(repoRoot, PROJECT_SKILLS_DIR, name, "SKILL.md") : path2.join(root, name, "SKILL.md");
}
function hookNameOf(hook) {
  return hook.trim().split(/\s+/)[0];
}
function hookFileOf(repoRoot, projectHooks, name) {
  const dir = projectHooks.has(name) ? path2.join(repoRoot, PROJECT_HOOKS_DIR) : path2.join(coreDirOf(repoRoot), "hooks");
  const file = path2.join(dir, `${name}${HOOK_EXTENSION}`);
  return fs2.existsSync(file) ? file : void 0;
}
function hookOrigin(projectHooks, name) {
  return projectHooks.has(name) ? PROJECT_HOOKS_ORIGIN : ".agent-factory/core/roles.yaml";
}
function hookDirLabel(projectHooks, name) {
  return projectHooks.has(name) ? "harness/hooks" : `${INSTALLED_CORE_DIR}/hooks`;
}
function hookCommandPath(name, claude) {
  return claude.project_hooks?.has(name) ? PROJECT_HOOK_PATH : claude.hook_path;
}
function mergeHookList(core, project) {
  return core === void 0 || Array.isArray(core) ? [...core ?? [], ...project ?? []] : core;
}
function withProjectHooks(neutral, binding) {
  const declared = binding.hooks ?? {};
  const roleHooks = declared.roles ?? {};
  for (const role of Object.keys(roleHooks)) {
    if (neutral.roles[role] === void 0) throw new Error(`${PROJECT_HOOKS_ORIGIN} \u203A roles names role "${role}", which roles.yaml does not declare`);
  }
  const projectHooks = new Set(
    [...declared.global ?? [], ...declared.session_start ?? [], ...declared.stop ?? [], ...Object.values(roleHooks).flat()].map(hookNameOf)
  );
  const roles = Object.fromEntries(
    Object.entries(neutral.roles).map(([role, config]) => [role, { ...config, hooks: [...config.hooks ?? [], ...roleHooks[role] ?? []] }])
  );
  return {
    ...neutral,
    roles,
    global_hooks: mergeHookList(neutral.global_hooks, declared.global),
    global_start_hooks: mergeHookList(neutral.global_start_hooks, declared.session_start),
    project_stop_hooks: mergeHookList(neutral.global_stop_hooks, declared.stop),
    project_global_hooks: declared.global ?? [],
    project_role_hooks: roleHooks,
    project_hooks: projectHooks
  };
}
var REVIEW_PANEL_ROLES = ["reviewer", "reviewer-security", "design-reviewer", "finding-verifier"];
var AGENT_ROLES = ["orchestrator", "developer", ...REVIEW_PANEL_ROLES, "proposal-reviewer", "revert-planner", "deliverer", "verify-runner"];
var CLAUDE_SKILLS_DIR = ".claude/skills";
var CODEX_SKILLS_DIR = ".codex/skills";
var CLAUDE_MODES_DIR = ".claude/agent-modes";
var CODEX_MODES_DIR = ".codex/agent-modes";
var MODE_SOURCES_DIR = "modes";
var CLAUDE_MODEL_ALIAS = /^claude-([a-z]+)-/;
var CLAUDE_EXPLORE = "Explore";
var LAUNCHED_ROLES = [...AGENT_ROLES.filter((role) => role !== "orchestrator"), "explore"];
function claudeModelAlias(neutral, claude, role) {
  const slug = claude.tiers[neutral.roles[role].tier];
  const alias = slug?.match(CLAUDE_MODEL_ALIAS)?.[1];
  if (alias === void 0)
    throw new Error(`.agent-factory/core/providers/claude.yaml maps the ${role} tier to "${slug}", which names no Agent model alias`);
  return alias;
}
function claudeLaunchModels(neutral, claude) {
  return Object.fromEntries(LAUNCHED_ROLES.map((role) => [role, claudeModelAlias(neutral, claude, role)]));
}
var claudeExploreLaunch = (exploreModel) => `an \`Agent\` call to the built-in \`${CLAUDE_EXPLORE}\` with \`model: "${exploreModel}"\` and \`run_in_background: false\`; that model is the explore role's \`roles.yaml\` tier (the built-in agent has no agent file and so no tier of its own: without that model it runs on the session model)`;
function claudeLaunchModelRule(launchModels) {
  const lines = LAUNCHED_ROLES.map((role) => `  - \`${role === "explore" ? CLAUDE_EXPLORE : role}\`: \`model: "${launchModels[role]}"\``);
  const rule = `ALWAYS pass the \`Agent\` tool's \`model\` on every sub-agent launch, set to the launched role's alias below (its \`roles.yaml\` tier mapped through \`.agent-factory/core/providers/claude.yaml\` \u203A \`tiers\`), and NEVER pass an effort override. \`${CLAUDE_EXPLORE}\` is launched with ${claudeExploreLaunch(launchModels.explore)}.`;
  return [rule, ...lines].join("\n");
}
var claudeRoleTokens = (launchModels) => ({
  "{{launch-model-rule}}": claudeLaunchModelRule(launchModels),
  "{{explore}}": CLAUDE_EXPLORE,
  "{{explore-launch}}": claudeExploreLaunch(launchModels.explore),
  "{{agents-dir}}": ".claude/agents",
  "{{skills-dir}}": CLAUDE_SKILLS_DIR,
  "{{modes-dir}}": CLAUDE_MODES_DIR,
  "{{continue-agent}}": "`SendMessage` addressed to that agent's id (the id returned when you launched it)",
  "{{foreground-launch}}": "an `Agent` call with its role's `model` (your role body \u203A Rules) and `run_in_background: false`",
  "{{reuse-agent}}": "launch a fresh agent of the same role and environment in the foreground with its template, the `Digest: <path>` line and a handover (the report paths of the batches done, the files they changed, the Decisions that bear on its work), never a continuation: a `SendMessage` returns at once and its reply arrives only after you end your turn",
  "{{token-log}}": "Run `.agent-factory/core/hooks/start-otel-receiver.sh </dev/null` as a plain foreground command, never with the shell tool's background option; it starts nothing when this project's receiver already answers. Never pass `--no-tokens` to `init`.",
  "{{explicit-model}}": "For every sub-agent, pass its role's alias as the orchestrator's Rules list it (`.claude/agents/orchestrator.md` \u203A Rules) as the Agent tool's `model`, never the frontmatter `model` of its agent file (a full model ID, which the Agent tool does not take). State in the run output the model of each role."
});
var CODEX_EXPLORE_LAUNCH = "`spawn_agent` of the `explore` agent followed by `wait_agent` on it, on its `roles.yaml` tier with no model argument";
var CODEX_ROLE_TOKENS = {
  "{{launch-model-rule}}": `NEVER pass a \`model\`, tier or effort override when launching a sub-agent: every role runs on its \`roles.yaml\` tier. The one exception is \`explore\`, launched with ${CODEX_EXPLORE_LAUNCH}.`,
  "{{explore}}": "explore",
  "{{explore-launch}}": CODEX_EXPLORE_LAUNCH,
  "{{agents-dir}}": ".codex/agents",
  "{{skills-dir}}": CODEX_SKILLS_DIR,
  "{{modes-dir}}": CODEX_MODES_DIR,
  "{{continue-agent}}": "`followup_task` addressed to that same agent",
  "{{foreground-launch}}": "`spawn_agent` followed by `wait_agent` on it",
  "{{reuse-agent}}": "continue it with `followup_task` addressed to that same agent and `wait_agent` for its reply, sending the next template's prompt and only the digest sections that changed, never the whole digest",
  "{{token-log}}": "This run has no telemetry: start no receiver and pass `--no-tokens` to `init`, which then creates no `tokens.md` (its tokens are null with the reason `Codex`).",
  "{{explicit-model}}": "For every sub-agent, read `.claude/agents/<role>.md` from the working tree and pass its frontmatter `model` as the Agent tool's `model` (definitions registered at session start may be stale). State in the run output the model of each role."
};
function renderRoleBody(body, tokens) {
  let rendered = body;
  for (const [token, value] of Object.entries(tokens)) {
    rendered = rendered.split(token).join(value);
  }
  return rendered;
}
var INCLUDE_LINE = /^\{\{include:(.*)\}\}$/;
var INCLUDE_NAME = /^[a-z0-9-]+$/;
function includeNameOf(line) {
  const match = line.trim().match(INCLUDE_LINE);
  return match ? match[1] : null;
}
function hasIncludeLine(text2) {
  return text2.split("\n").some((line) => includeNameOf(line) !== null);
}
function resolveRoleIncludes(body, readInclude) {
  return body.split("\n").map((line) => {
    const name = includeNameOf(line);
    if (name === null) return line;
    if (!INCLUDE_NAME.test(name)) throw new Error(`invalid role include name "${name}"`);
    const included = readInclude(name);
    if (hasIncludeLine(included)) throw new Error(`nested include: .agent-factory/core/roles/${name}.md contains an include line`);
    return included.replace(/^\n+/, "").replace(/\s+$/, "");
  }).join("\n");
}
function roleIncludeReader(rolesDir) {
  return (name) => {
    const file = path2.join(rolesDir, `${name}.md`);
    if (!fs2.existsSync(file)) throw new Error(`unknown include "${name}": .agent-factory/core/roles/${name}.md does not exist`);
    return fs2.readFileSync(file, "utf8");
  };
}
function readRoleBody(coreDir, role) {
  const rolesDir = path2.join(coreDir, "roles");
  return resolveRoleIncludes(fs2.readFileSync(path2.join(rolesDir, `${role}.md`), "utf8"), roleIncludeReader(rolesDir));
}
function renderProjectText(text2, binding, file, slotsDir) {
  const renderSlot = (slot, name) => renderProjectText(slot, binding, `harness/slots/${name}.md`);
  const withSlots = slotsDir === void 0 ? text2 : renderProjectSlots(text2, slotsDir, renderSlot);
  return renderProjectTokens(renderProjectBlocks(withSlots, binding, PROJECT_BLOCK_RENDERERS, file), binding, file);
}
var INLINE_INCLUDE_TOKEN = /\{\{include:[a-z0-9-]+\}\}/g;
function renderRole(coreDir, role, binding, providerTokens, batch) {
  const file = `.agent-factory/core/roles/${role}.md`;
  const rendered = renderBatchText(
    renderRoleBody(renderProjectText(readRoleBody(coreDir, role), binding, file, batch.slotsDir), providerTokens),
    batch
  );
  assertTokensResolved(rendered.replace(INLINE_INCLUDE_TOKEN, ""), file);
  return rendered;
}
function buildModeFiles(coreDir, binding, providerTokens, modesDir, batch) {
  const sourcesDir = path2.join(coreDir, "roles", MODE_SOURCES_DIR);
  if (!fs2.existsSync(sourcesDir)) return [];
  return readDirFiles(sourcesDir, MODE_SOURCES_DIR).filter((entry) => entry.path.endsWith(".md")).map((entry) => ({
    path: `${modesDir}${entry.path.slice(MODE_SOURCES_DIR.length)}`,
    content: Buffer.from(renderRole(coreDir, entry.path.slice(0, -".md".length), binding, providerTokens, batch), "utf8")
  }));
}
function skillTokens(provider, roleTokens) {
  const skill = {
    "{{attribution}}": provider.attribution,
    "{{agent_name}}": provider.agent_name
  };
  return { skill, process: { ...roleTokens, ...skill } };
}
function renderSkillText(entry, name, tokens, binding, batch) {
  const text2 = entry.content.toString("utf8");
  if (!PROCESS_SKILLS.includes(name)) return renderRoleBody(text2, tokens.skill);
  const rendered = renderBatchText(renderRoleBody(renderProjectText(text2, binding, entry.path, batch.slotsDir), tokens.process), batch);
  assertTokensResolved(rendered, entry.path);
  return rendered;
}
function buildSkillFiles(skillsRoots, name, outputDir, tokens, binding, batch) {
  const sourceDir = `.agents/skills/${name}`;
  const skillsRoot = findSkillDir(skillsRoots, name);
  return readDirFiles(path2.join(skillsRoot, name), sourceDir).map((entry) => ({
    path: `${outputDir}/${name}${entry.path.slice(sourceDir.length)}`,
    content: Buffer.from(renderSkillText(entry, name, tokens, binding, batch), "utf8")
  }));
}
function listGeneratedSkills(skillsRoots) {
  return [...new Set(skillsRoots.flatMap(skillNamesIn))].sort();
}
function renderInstructions(harnessDir, binding) {
  return renderProjectText(readText(path2.join(harnessDir, "instructions.md")), binding, "harness/instructions.md");
}
function renderRule(harnessDir, app, binding) {
  return renderProjectText(readText(path2.join(harnessDir, "rules", `${app}.md`)), binding, `harness/rules/${app}.md`);
}
var SETTINGS_PLANS_DIRECTORY = ".claude/plans";
var SETTINGS_MAIN_AGENT = "orchestrator";
function productLine(binding) {
  return `${binding.product.name}: ${binding.product.description}`;
}
function renderClaudeInstructionsAppendix(binding) {
  return `# CLAUDE.md

${productLine(binding)}

## Mandatory role: orchestrator

In this repository you always act as the \`orchestrator\` agent.

`;
}
function ruleAppsFromBinding(binding) {
  return binding.environments.filter((environment) => environment.rules_app !== false).sort((first, second) => first.rules_app - second.rules_app).map((environment) => environment.id);
}
var ROLES_ORIGIN = ".agent-factory/core/roles.yaml";
var PROJECT_SKILLS_ORIGIN = "harness/project.yaml \u203A role_skills";
var PROJECT_BATCH_SKILLS_ORIGIN = "harness/project.yaml \u203A role_batch_skills";
function unionOf(...lists) {
  return [...new Set(lists.flat())];
}
function mergeRoleSkills(rolesYamlRole, binding, role) {
  const skills = unionOf(rolesYamlRole.skills ?? [], binding.role_skills?.[role] ?? []);
  const batchSkills = {};
  const sources = [
    [ROLES_ORIGIN, rolesYamlRole.batch_skills ?? {}],
    [PROJECT_BATCH_SKILLS_ORIGIN, binding.role_batch_skills?.[role] ?? {}]
  ];
  for (const [origin, declared] of sources) {
    for (const [batch, names] of Object.entries(declared)) {
      for (const name of names) {
        if (!skills.includes(name)) {
          throw new Error(`${origin} role "${role}" batch "${batch}" names skill "${name}", which is not in the role's skills`);
        }
      }
      batchSkills[batch] = unionOf(batchSkills[batch] ?? [], names);
    }
  }
  return { skills, batchSkills };
}
function withProjectRoleSkills(neutral, binding, repoRoot) {
  for (const [origin, declared] of [
    [PROJECT_SKILLS_ORIGIN, binding.role_skills],
    [PROJECT_BATCH_SKILLS_ORIGIN, binding.role_batch_skills]
  ]) {
    for (const role of Object.keys(declared ?? {})) {
      if (neutral.roles[role] === void 0) throw new Error(`${origin} names role "${role}", which .agent-factory/core/roles.yaml does not declare`);
    }
  }
  for (const [role, names] of Object.entries(binding.role_skills ?? {})) {
    for (const name of names) {
      if (findSkillDir(skillRoots(repoRoot), name) === void 0) {
        throw new Error(`${PROJECT_SKILLS_ORIGIN} role "${role}" registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
      }
    }
  }
  const roles = Object.fromEntries(
    Object.entries(neutral.roles).map(([role, config]) => {
      const { skills, batchSkills } = mergeRoleSkills(config, binding, role);
      return [role, { ...config, skills, batch_skills: batchSkills }];
    })
  );
  return { ...neutral, roles };
}
var PROCESS_SKILLS = ["task", "deliver-pr", "code-review-pr", "plan-audit", "explore", "create-issue", "setup"];
var HARNESS_ENVIRONMENT = {
  id: HARNESS_ENVIRONMENT_ID,
  label: "Harness",
  skills: [{ topic: "plan review of the exploration note (orchestrator only)", names: ["plan-audit"] }],
  batch: {
    green_batches: "one per coherent area",
    strategy: "Harness prose: green batches \u2192 review panel (no red rows, no close); harness code (hook or script code): red rows in that code's `*.test.mjs` \u2192 one batch per harness area \u2192 close when a close task is left",
    parallel: "No (sequential)"
  },
  paths: HARNESS_ENVIRONMENT_PATHS,
  security_review: false,
  domain_design_paths: [],
  domain_design_skills: []
};
var ENVIRONMENT_CONFIG_HEADER = [
  "| Env | Harness Path | Harness Docs (read in full) | Skills (by topic, loaded on demand) | Test Command | Paths | Domain design (paths \u2192 skills) | Security lens |",
  "|-----|-------------|-------------|--------------|--------------|-------|--------------|---------------|"
];
var EMPTY_CELL = "\u2014";
var SECURITY_LENS_ON = "yes";
var BATCH_STRATEGIES_HEADER = [
  "The green batches of each environment are ordered steps of the entry's one `cycle` developer, after its contract and red tests and before its close work when a close task is left; `Parallel?` applies only across environments, never within one:",
  "",
  "| Env | Green batches | Strategy | Parallel? |",
  "|-----|---------|----------|-----------|"
];
var TEST_COMMANDS_HEADER = ["| Entorno | Comando |", "|---------|---------|"];
var CELL_ITEM_SEPARATOR = " \xB7 ";
var LINT_FILES_PLACEHOLDER = "<file> <file> \u2026";
function harnessEnvironmentOf(binding) {
  if (binding.harness === void 0) return void 0;
  return { ...HARNESS_ENVIRONMENT, docs: binding.harness.docs };
}
function environmentsWithHarness(binding) {
  const { harness } = binding.tests.verification;
  if (harness === void 0) return binding.environments;
  const environment = harnessEnvironmentOf(binding);
  const lint = binding.ci.lint_files.replace(LINT_FILES_PLACEHOLDER, "harness scripts");
  const checks = binding.ci.lint_files === "none" ? [harness] : [harness, lint];
  return [...binding.environments, { ...environment, test_command: harness, checks }];
}
function skillsCell(skills) {
  return skills.map(({ topic, names }) => `${topic}: ${names.join(", ")}`).join(CELL_ITEM_SEPARATOR);
}
function codeList(values, separator = ", ") {
  return values.map((value) => `\`${value}\``).join(separator);
}
function domainDesignCell(environment) {
  if (environment.domain_design_paths.length === 0) return EMPTY_CELL;
  return `${codeList(environment.domain_design_paths)} \u2192 ${environment.domain_design_skills.join(", ")}`;
}
function securityLensCell(environment) {
  return environment.security_review ? SECURITY_LENS_ON : EMPTY_CELL;
}
function renderEnvironmentConfigBlock(binding) {
  const rows = environmentsWithHarness(binding).map(
    (environment) => `| ${environment.id} | \`${environment.docs.path}\` | ${environment.docs.read_in_full.join(", ")} | ${skillsCell(environment.skills)} | \`${environment.test_command}\` | ${codeList(environment.paths)} | ${domainDesignCell(environment)} | ${securityLensCell(environment)} |`
  );
  return [...ENVIRONMENT_CONFIG_HEADER, ...rows].join("\n");
}
function bindingTextBlock(dottedKey) {
  return (binding) => resolveProjectKey(binding, dottedKey).replace(/\s+$/, "");
}
var EXPLORE_ENVIRONMENTS_HEADER = ["| Signal in the idea | Environment |", "|---|---|"];
var ENVIRONMENT_PATHS_HEADER = ["| Path prefix | Environment |", "|---|---|"];
function withoutTrailingSlash(value) {
  return value.replace(/\/$/, "");
}
function renderExploreEnvironmentsBlock(binding) {
  const rows = environmentsByTasksRank(binding).map(
    (environment) => `| ${environment.explore_signal} | ${environment.label} (\`${withoutTrailingSlash(environment.paths[0])}\`) |`
  );
  return [...EXPLORE_ENVIRONMENTS_HEADER, ...rows].join("\n");
}
function renderEnvironmentPathsBlock(binding) {
  const rows = environmentsWithHarness(binding).map((environment) => `| ${codeList(environment.paths)} | ${environment.id} |`);
  return [...ENVIRONMENT_PATHS_HEADER, ...rows].join("\n");
}
function renderBatchStrategiesBlock(binding) {
  const rows = environmentsWithHarness(binding).map(({ id, batch }) => `| ${id} | ${batch.green_batches} | ${batch.strategy} | ${batch.parallel} |`);
  return [...BATCH_STRATEGIES_HEADER, ...rows].join("\n");
}
function renderTestCommandsBlock(binding) {
  const rows = binding.test_commands.map(({ label, command }) => `| ${label} | \`${command}\` |`);
  return [...TEST_COMMANDS_HEADER, ...rows].join("\n");
}
var ENVIRONMENT_CHECKS_HEADER = ["| Env | Unit projects | UI root | Checks |", "|-----|---------------|---------|--------|"];
var TEST_KINDS_HEADER = [
  "| Kind | Environment | Files | Skill | Before | Checks | Run | Dir | In session | Captures | UI |",
  "|------|-------------|-------|-------|--------|--------|-----|-----|------------|----------|----|"
];
var NO_TEST_KIND = "No test kind is declared in this project.";
function codeCell(values) {
  return values.length === 0 ? EMPTY_CELL : codeList(values, CELL_ITEM_SEPARATOR);
}
function yesNo(value) {
  return value ? "yes" : "no";
}
function renderEnvironmentChecksBlock(binding) {
  const rows = environmentsWithHarness(binding).map((environment) => {
    const unitProjects = environment.tests?.unit_projects ?? [];
    const uiRoot = environment.ui?.source === void 0 ? EMPTY_CELL : `\`${environment.ui.source}\``;
    return `| ${environment.id} | ${unitProjects.length === 0 ? EMPTY_CELL : unitProjects.join(", ")} | ${uiRoot} | ${codeCell(environment.checks ?? [])} |`;
  });
  return [...ENVIRONMENT_CHECKS_HEADER, ...rows].join("\n");
}
function renderTestKindsBlock(binding) {
  const { kinds } = binding.tests;
  if (kinds.length === 0) return NO_TEST_KIND;
  const rows = kinds.map(
    (kind) => `| ${kind.id} | ${kind.environment} | ${codeCell(kind.files)} | ${kind.skill} | ${codeCell(kind.before ?? [])} | ${codeCell(kind.checks ?? [])} | \`${kind.run}\` | ${kind.dir === void 0 ? EMPTY_CELL : `\`${kind.dir}\``} | ${yesNo(kind.in_session)} | ${yesNo(kind.captures)} | ${yesNo(binding.environments.find(({ id }) => id === kind.environment)?.ui?.source !== void 0)} |`
  );
  return [...TEST_KINDS_HEADER, ...rows].join("\n");
}
var PROJECT_BLOCK_RENDERERS = {
  "environment-checks": renderEnvironmentChecksBlock,
  "test-kinds": renderTestKindsBlock,
  "environment-config": renderEnvironmentConfigBlock,
  "batch-strategies": renderBatchStrategiesBlock,
  "test-commands": renderTestCommandsBlock,
  "report-summary-template": bindingTextBlock("reports.templates.summary"),
  "report-follow-up-template": bindingTextBlock("reports.templates.follow_up"),
  "report-doubt-template": bindingTextBlock("reports.templates.doubt"),
  "explore-environments": renderExploreEnvironmentsBlock,
  "environment-paths": renderEnvironmentPathsBlock,
  "ci-local-hook-coverage": bindingTextBlock("ci.templates.local_hook_coverage")
};
var GITATTRIBUTES_BEGIN = "# BEGIN harness-generated (managed by .agent-factory/bin/build.mjs)";
var GITATTRIBUTES_END = "# END harness-generated";
function gitattributesEntries(ruleApps) {
  return [
    ".claude/agents/** linguist-generated=true",
    `${CLAUDE_MODES_DIR}/** linguist-generated=true`,
    ".claude/skills/** linguist-generated=true",
    ".claude/rules/** linguist-generated=true",
    ".claude/settings.json linguist-generated=true",
    ".agent-factory/binding.json linguist-generated=true",
    ".agent-factory/core/** linguist-generated=true",
    ".agent-factory/bin/** linguist-generated=true",
    ".agent-factory/core.sha256 linguist-generated=true",
    ".agent-factory/version linguist-generated=true",
    "CLAUDE.md linguist-generated=true",
    ".codex/agents/** linguist-generated=true",
    `${CODEX_MODES_DIR}/** linguist-generated=true`,
    ".codex/hooks/** linguist-generated=true",
    ".codex/skills/** linguist-generated=true",
    ".codex/config.toml linguist-generated=true",
    ".codex/hooks.json linguist-generated=true",
    "AGENTS.md linguist-generated=true",
    ...ruleApps.map((app) => `apps/${app}/AGENTS.md linguist-generated=true`)
  ];
}
var GITIGNORE_BEGIN = "# BEGIN harness-generated (managed by .agent-factory/bin/build.mjs)";
var GITIGNORE_END = "# END harness-generated";
var GITIGNORE_ENTRIES = [
  ".agent-factory/previous/",
  ".codex/sessions/",
  ".codex/history/",
  ".codex/history.jsonl",
  ".codex/log/",
  ".codex/logs/",
  ".codex/*.log",
  ".codex/trust.json"
];
function readText(absPath) {
  return fs2.readFileSync(absPath, "utf8");
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function readDirFiles(absDir, relBase) {
  const entries = [];
  for (const name of fs2.readdirSync(absDir).sort()) {
    const abs = path2.join(absDir, name);
    const rel = path2.posix.join(relBase, name);
    if (fs2.statSync(abs).isDirectory()) {
      entries.push(...readDirFiles(abs, rel));
    } else {
      entries.push({ path: rel, content: fs2.readFileSync(abs) });
    }
  }
  return entries;
}
function roleHookCommand(hook, claude, repoRoot) {
  const [name, ...args] = hook.trim().split(/\s+/);
  if (hookFileOf(repoRoot, claude.project_hooks, name) === void 0) {
    throw new Error(
      `${hookOrigin(claude.project_hooks, name)} lists role hook "${name}" but ${hookDirLabel(claude.project_hooks, name)}/${name}.sh does not exist`
    );
  }
  return [`${hookCommandPath(name, claude)}/${name}.sh`, ...args].join(" ");
}
function buildAgentFrontmatter(role, neutral, claude, repoRoot) {
  const roleConfig = claude.roles[role];
  const model = claude.tiers[neutral.tier];
  const effortValue = claude.effort[neutral.effort];
  const lines = [];
  lines.push(`name: ${role}`);
  lines.push(`description: ${roleConfig.description}`);
  lines.push(`model: ${model}`);
  lines.push(`color: ${roleConfig.color}`);
  if (roleConfig.permission_mode) lines.push(`permissionMode: ${roleConfig.permission_mode}`);
  lines.push(`maxTurns: ${roleConfig.max_turns}`);
  if (effortValue !== void 0) lines.push(`effort: ${effortValue}`);
  if (roleConfig.tools) lines.push(`tools: ${roleConfig.tools}`);
  if (roleConfig.disallowed_tools) lines.push(`disallowedTools: ${roleConfig.disallowed_tools}`);
  lines.push("hooks:");
  lines.push("  PreToolUse:");
  lines.push(`    - matcher: "${claude.hook_matchers.join("|")}"`);
  lines.push("      hooks:");
  for (const hook of neutral.hooks) {
    lines.push("        - type: command");
    lines.push(`          command: "${roleHookCommand(hook, claude, repoRoot)}"`);
  }
  return `---
${lines.join("\n")}
---
`;
}
var PROJECT_SKILLS_HEADING = "## Project skills (load on demand)";
var PROJECT_SKILLS_INTRO = "Registered for your role in `.agent-factory/core/roles.yaml` and `harness/project.yaml`; none is preloaded. Read a `SKILL.md` in full when the `## Skills` section of your context digest lists it or your protocol above tells you to; do not load the others.";
var PROJECT_SKILLS_NONE = "None registered for this role in `.agent-factory/core/roles.yaml` or `harness/project.yaml`.";
function readSkillDescription(repoRoot, name, binding) {
  const skillFile = findSkillFile(repoRoot, name);
  if (!fs2.existsSync(skillFile)) {
    throw new Error(`.agent-factory/core/roles.yaml registers skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`);
  }
  const relPath = `.agents/skills/${name}/SKILL.md`;
  const frontmatter = readText(skillFile).match(/^---\n([\s\S]*?)\n---\n/);
  if (!frontmatter) throw new Error(`${relPath} has no frontmatter block`);
  let metadata;
  try {
    metadata = (0, import_yaml2.parse)(frontmatter[1]);
  } catch (error) {
    throw new Error(`${relPath} has invalid YAML frontmatter: ${error.message}`);
  }
  for (const field of ["name", "description"]) {
    const value = metadata?.[field];
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`${relPath} frontmatter needs a non-empty \`${field}\``);
    }
  }
  const description = PROCESS_SKILLS.includes(name) ? renderProjectTokens(metadata.description, binding, relPath) : metadata.description;
  return description.replace(/\s+/g, " ").trim();
}
function renderProjectSkillsSection(repoRoot, skills, skillsDir, binding) {
  if (skills.length === 0) return `${PROJECT_SKILLS_HEADING}

${PROJECT_SKILLS_NONE}
`;
  const lines = skills.map((name) => `- \`${name}\` \u2014 ${readSkillDescription(repoRoot, name, binding)} \u2014 \`${skillsDir}/${name}/SKILL.md\``);
  return `${PROJECT_SKILLS_HEADING}

${PROJECT_SKILLS_INTRO}

${lines.join("\n")}
`;
}
var NO_BATCH_SKILLS = "None";
var BATCH_SKILLS_TOKEN = /\{\{batch-skills:([^.{}]*)\.([^{}]*)\}\}/g;
function isPlainMapping(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readRoleBatchSkills(role, roleConfig, skillsSourceDirs) {
  const declared = roleConfig.batch_skills ?? {};
  if (!isPlainMapping(declared))
    throw new Error(`.agent-factory/core/roles.yaml role "${role}" \`batch_skills\` must map each batch to a list of skill names`);
  const registered = roleConfig.skills ?? [];
  const batches = {};
  for (const [batch, skills] of Object.entries(declared)) {
    if (!Array.isArray(skills) || skills.some((name) => typeof name !== "string" || name.trim() === "")) {
      throw new Error(`.agent-factory/core/roles.yaml role "${role}" batch_skills "${batch}" must be a list of skill names`);
    }
    for (const name of skills) {
      if (!registered.includes(name)) {
        throw new Error(
          `.agent-factory/core/roles.yaml role "${role}" batch_skills "${batch}" names skill "${name}", which is not in the role's \`skills:\``
        );
      }
      if (findSkillDir(skillsSourceDirs, name) === void 0) {
        throw new Error(
          `.agent-factory/core/roles.yaml role "${role}" batch_skills "${batch}" names skill "${name}" but .agents/skills/${name}/SKILL.md does not exist`
        );
      }
    }
    batches[batch] = [...skills];
  }
  return batches;
}
function readBatchSkills(neutral, skillsSourceDirs) {
  return Object.fromEntries(
    Object.entries(neutral.roles).map(([role, roleConfig]) => [role, readRoleBatchSkills(role, roleConfig, skillsSourceDirs)])
  );
}
function lineIndentBefore(text2, offset) {
  const linePrefix = text2.slice(text2.lastIndexOf("\n", offset - 1) + 1, offset);
  return /^[ \t]*$/.test(linePrefix) ? linePrefix : "";
}
function renderBatchSkillsTokens(text2, batchSkills, skillsDir, referencedBatches) {
  return text2.replace(BATCH_SKILLS_TOKEN, (token, role, batch, offset) => {
    if (!Object.hasOwn(batchSkills, role)) throw new Error(`${token} names role "${role}", which .agent-factory/core/roles.yaml does not declare`);
    if (!Object.hasOwn(batchSkills[role], batch)) {
      throw new Error(`${token} names batch "${batch}", which role "${role}" does not declare in its batch_skills`);
    }
    referencedBatches.add(`${role}.${batch}`);
    const names = batchSkills[role][batch];
    if (names.length === 0) return NO_BATCH_SKILLS;
    return names.map((name) => `\`${skillsDir}/${name}/SKILL.md\``).join(`
${lineIndentBefore(text2, offset)}`);
  });
}
function assertBatchesReferenced(batchSkills, referencedBatches) {
  for (const [role, batches] of Object.entries(batchSkills)) {
    for (const batch of Object.keys(batches)) {
      if (!referencedBatches.has(`${role}.${batch}`)) {
        throw new Error(
          `.agent-factory/core/roles.yaml role "${role}" declares batch_skills "${batch}" but no source references {{batch-skills:${role}.${batch}}}`
        );
      }
    }
  }
}
function batchSkillsContext(neutral, repoRoot, skillsDir) {
  return {
    skills: readBatchSkills(neutral, skillRoots(repoRoot)),
    skillsDir,
    referenced: /* @__PURE__ */ new Set(),
    slotsDir: path2.join(repoRoot, PROJECT_SLOTS_DIR)
  };
}
function renderBatchText(text2, batch) {
  return renderBatchSkillsTokens(text2, batch.skills, batch.skillsDir, batch.referenced);
}
function appendProjectSkills(body, section) {
  return `${body.replace(/\s+$/, "")}

${section}`;
}
function readHookList(neutral, repoRoot, key, label) {
  const hooks = neutral[key] ?? [];
  if (!Array.isArray(hooks) || hooks.some((name) => typeof name !== "string" || name.trim() === "")) {
    throw new Error(`.agent-factory/core/roles.yaml \`${key}\` must be a list of hook names`);
  }
  for (const name of hooks) {
    if (hookFileOf(repoRoot, neutral.project_hooks, name) === void 0) {
      throw new Error(
        `${hookOrigin(neutral.project_hooks, name)} lists ${label} "${name}" but ${hookDirLabel(neutral.project_hooks, name)}/${name}.sh does not exist`
      );
    }
  }
  return hooks;
}
var readGlobalHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_hooks", "global hook");
var readGlobalPostHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_post_hooks", "global post hook");
var CODEX_DISPATCH_SOURCE = `${INSTALLED_CORE_DIR}/hooks/codex-dispatch.sh`;
var CODEX_DISPATCH_CASE = /^\s*case\s/m;
var CODEX_DISPATCH_GLOBAL_MARKER = "# project-global-hooks\n";
var CODEX_DISPATCH_ROLE_MARKER = "# project-role-hooks\n";
function dispatchProjectHookLine(hook) {
  const [name, ...args] = hook.trim().split(/\s+/);
  return ["run_project_hook", `${name}${HOOK_EXTENSION}`, ...args].join(" ");
}
function dispatchRoleArms(roleHooks) {
  const arms = Object.entries(roleHooks).filter(([, hooks]) => hooks.length > 0).map(([role, hooks]) => [`  ${role})`, ...hooks.map((hook) => `    ${dispatchProjectHookLine(hook)}`), "    ;;"].join("\n"));
  return arms.length === 0 ? "" : `case "$agent_type" in
${arms.join("\n")}
esac
`;
}
function renderCodexDispatch(dispatch, neutral) {
  const globalLines = neutral.project_global_hooks.map((hook) => `${dispatchProjectHookLine(hook)}
`).join("");
  const roleArms = dispatchRoleArms(neutral.project_role_hooks);
  for (const [marker, content] of [
    [CODEX_DISPATCH_GLOBAL_MARKER, globalLines],
    [CODEX_DISPATCH_ROLE_MARKER, roleArms]
  ]) {
    if (content !== "" && !dispatch.includes(marker)) {
      throw new Error(`${CODEX_DISPATCH_SOURCE} has no \`${marker.trim()}\` line where the project hooks of ${PROJECT_HOOKS_ORIGIN} are dispatched`);
    }
  }
  return dispatch.replace(CODEX_DISPATCH_GLOBAL_MARKER, () => globalLines).replace(CODEX_DISPATCH_ROLE_MARKER, () => roleArms);
}
function codexDispatchRunsHook(dispatch, name) {
  const caseStart = dispatch.search(CODEX_DISPATCH_CASE);
  const beforeCase = caseStart < 0 ? dispatch : dispatch.slice(0, caseStart);
  const hookLine = new RegExp(`^\\s*(?:[A-Za-z_]\\w*=\\S*\\s+)*run_hook\\s+${escapeRegExp(name)}\\.sh\\s*$`, "m");
  return hookLine.test(beforeCase);
}
function assertCodexDispatchRunsGlobalHooks(globalHooks, dispatch) {
  for (const name of globalHooks) {
    if (!codexDispatchRunsHook(dispatch, name)) {
      throw new Error(
        `.agent-factory/core/roles.yaml lists global hook "${name}" but ${CODEX_DISPATCH_SOURCE} (codex-dispatch) does not run \`run_hook ${name}.sh\` before its \`case\``
      );
    }
  }
}
var readGlobalSessionHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_session_hooks", "global session hook");
var readGlobalStartHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_start_hooks", "global start hook");
var readProjectStopHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "project_stop_hooks", "stop hook");
var readGlobalHandbackHooks = (neutral, repoRoot) => readHookList(neutral, repoRoot, "global_handback_hooks", "global handback hook");
var SETTINGS_HANDBACK_MATCHER = "SubagentHandback";
var SETTINGS_SESSION_EVENTS = ["UserPromptSubmit", "Stop", "SubagentStart", "SubagentStop"];
var SETTINGS_START_EVENT = "SessionStart";
var SETTINGS_STOP_EVENT = "Stop";
function commandHooks(hookNames, claude) {
  return hookNames.map((hook) => ({
    type: "command",
    command: `${hookCommandPath(hook, claude)}/${hook}.sh`
  }));
}
function settingsHookEntry(hookNames, claude) {
  return { matcher: claude.hook_matchers[0], hooks: commandHooks(hookNames, claude) };
}
function sessionHookEvents(sessionHooks, claude) {
  if (sessionHooks.length === 0) return {};
  return Object.fromEntries(SETTINGS_SESSION_EVENTS.map((event) => [event, [{ hooks: commandHooks(sessionHooks, claude) }]]));
}
function handbackHookEntries(handbackHooks, claude) {
  if (handbackHooks.length === 0) return [];
  return [{ matcher: SETTINGS_HANDBACK_MATCHER, hooks: commandHooks(handbackHooks, claude) }];
}
function startHookEvent(startHooks, claude) {
  if (startHooks.length === 0) return {};
  return { [SETTINGS_START_EVENT]: [{ hooks: commandHooks(startHooks, claude) }] };
}
function postToolHookEvent(postToolHooks, claude) {
  if (postToolHooks.length === 0) return {};
  return { PostToolUse: [settingsHookEntry(postToolHooks, claude)] };
}
function readSettingsEnv(claude) {
  const env = claude.env ?? {};
  const isMapping = typeof env === "object" && env !== null && !Array.isArray(env);
  if (!isMapping || Object.values(env).some((value) => typeof value !== "string")) {
    throw new Error(".agent-factory/core/providers/claude.yaml `env` must be a mapping of variable names to string values");
  }
  return env;
}
function readSettingsPermissionsAllow(claude) {
  const allow = claude.permissions_allow ?? [];
  if (!Array.isArray(allow) || allow.some((rule) => typeof rule !== "string" || rule.trim() === "")) {
    throw new Error(".agent-factory/core/providers/claude.yaml `permissions_allow` must be a list of permission rules");
  }
  return allow;
}
function readSettingsPermissionsDeny(claude) {
  const deny = claude.permissions_deny ?? [];
  if (!Array.isArray(deny) || deny.some((rule) => typeof rule !== "string" || rule.trim() === "")) {
    throw new Error(".agent-factory/core/providers/claude.yaml `permissions_deny` must be a list of permission rules");
  }
  return deny;
}
function settingsPermissionsDeny(claude, binding) {
  const forgeRule = binding.ci.forge.toLowerCase() === "github" ? [`mcp__${binding.ci.forge_connector}__merge_pull_request`] : [];
  return [...readSettingsPermissionsDeny(claude), ...binding.permissions?.deny ?? [], ...forgeRule];
}
function withStopHooks(events, stopHooks, claude) {
  if (stopHooks.length === 0) return events;
  return { ...events, [SETTINGS_STOP_EVENT]: [...events[SETTINGS_STOP_EVENT] ?? [], { hooks: commandHooks(stopHooks, claude) }] };
}
function buildSettings(neutralRoles, { globalHooks, postHooks, sessionHooks, handbackHooks = [], startHooks, stopHooks = [] }, claude, binding) {
  const preToolHooks = [...globalHooks, ...neutralRoles[SETTINGS_MAIN_AGENT].session_hooks ?? []];
  const env = readSettingsEnv(claude);
  const allow = readSettingsPermissionsAllow(claude);
  const deny = settingsPermissionsDeny(claude, binding);
  const events = {
    PreToolUse: [settingsHookEntry(preToolHooks, claude), ...handbackHookEntries(handbackHooks, claude)],
    ...postToolHookEvent([...postHooks, ...sessionHooks], claude),
    ...sessionHookEvents(sessionHooks, claude),
    ...startHookEvent(startHooks, claude)
  };
  const settings2 = {
    plansDirectory: SETTINGS_PLANS_DIRECTORY,
    agent: SETTINGS_MAIN_AGENT,
    ...Object.keys(env).length > 0 ? { env } : {},
    ...allow.length > 0 || deny.length > 0 ? { permissions: { ...allow.length > 0 ? { allow } : {}, ...deny.length > 0 ? { deny } : {} } } : {},
    hooks: withStopHooks(events, stopHooks, claude)
  };
  return `${JSON.stringify(settings2, null, "	")}
`;
}
function applyGitattributes(current, ruleApps) {
  const marker = new RegExp(`\\n?${escapeRegExp(GITATTRIBUTES_BEGIN)}[\\s\\S]*?${escapeRegExp(GITATTRIBUTES_END)}\\n?`);
  let base = current.replace(marker, "");
  if (!base.endsWith("\n")) base += "\n";
  const block2 = `${[GITATTRIBUTES_BEGIN, ...gitattributesEntries(ruleApps), GITATTRIBUTES_END].join("\n")}
`;
  return `${base}
${block2}`;
}
function applyGitignore(current) {
  const marker = new RegExp(`\\n?${escapeRegExp(GITIGNORE_BEGIN)}[\\s\\S]*?${escapeRegExp(GITIGNORE_END)}\\n?`);
  let base = current.replace(marker, "");
  if (!base.endsWith("\n")) base += "\n";
  const block2 = `${[GITIGNORE_BEGIN, ...GITIGNORE_ENTRIES, GITIGNORE_END].join("\n")}
`;
  return `${base}
${block2}`;
}
var CODEX_AGENT_ROLES = ["developer", ...REVIEW_PANEL_ROLES, "proposal-reviewer", "revert-planner", "deliverer", "explore", "verify-runner"];
var CODEX_MAIN_AGENT = "orchestrator";
var CODEX_SANDBOX_MODE = "workspace-write";
var CODEX_READ_ONLY_SANDBOX_MODE = "read-only";
var CODEX_READ_ONLY_ROLES = ["explore"];
var CODEX_NETWORK_ROLES = ["deliverer"];
var CODEX_AGENTS_MAX_DEPTH = 1;
var CODEX_DISPATCH_COMMAND = 'bash "$(git rev-parse --show-toplevel)/.codex/hooks/dispatch.sh"';
var CODEX_DISPATCH_TIMEOUT = 30;
var CODEX_EXECUTABLE_MODE = 493;
var CODEX_ROLE_DESCRIPTIONS = {
  orchestrator: "Orchestrator. Reads the task, detects the environment, plans batches, delegates to developer and reviewer, and never writes code directly.",
  developer: "Develops one queue entry in one environment from the orchestrator's context digest in one cycle launch (the contract, then the red unit tests it commits, then every green batch in order without editing the red files, then the close work); also does review fix rounds, and reports to .agent-runs/.",
  reviewer: "Reviews one environment's diff of a block or pull request with three checklists: correctness and requirements; conventions, accessibility, domain and reuse; tests and stability; never edits code, never runs verification.",
  "proposal-reviewer": "Reviews the plan of one exploration note before any issue or code depends on it; never edits the note or code, never runs verification.",
  "reviewer-security": "Security reviewer of the review panel: reviews every block that touches backend, with every touched environment's digest, for tenant isolation, authorization, input bounds, raw queries, secrets, webhooks and outbound calls, and personal data; never edits code, never runs verification.",
  "design-reviewer": "Design reviewer of the review panel: compares each close capture with its design artboard at every width of the design index and records the differences a user notices as CRITICAL Design findings, minor ones as WARNING, and every missing capture as CRITICAL; never edits code, never runs verification.",
  "finding-verifier": "Read-only verifier of one review round: takes every finding the consolidation lists for verification, assumes each is false, traces the code and records CONFIRMED, REFUTED or UNPROVEN with a file:line reason; never edits code, never runs anything.",
  "revert-planner": "Assesses how reversible the database migrations a block or pull request adds or modifies are (\u{1F7E2}/\u{1F7E1}/\u{1F534}) and writes the Rollback section, in the report language of the project, the orchestrator copies into its final result and the PR body. Launched by the orchestrator only when migration folders are added or modified. Writes only .agent-runs/revert_<change>.md; NEVER edits code or migrations, NEVER asks questions, NEVER runs verification, NEVER blocks.",
  deliverer: "Delivers a block the orchestrator has finished: runs deliver-pr from the commits to a watched pull request from the orchestrator's result file, and hands back every failure that needs a code change. Writes only .agent-runs/; never edits code, tests or artifacts, never runs verification.",
  explore: "Read-only broad exploration. Answers a focused question at a stated breadth with file:line citations; never writes source, never runs verification.",
  "verify-runner": "Runs the verification commands of the environments the orchestrator names for one block and writes per command its PASS/FAIL and output tail to .agent-runs/; replies with the report path and a short PASS/FAIL block with the first failures. Never edits code, tests or artifacts, never fixes a failure, never asks."
};
function sourceRootsList(binding) {
  return binding.code_roots.map((root) => `\`${root}\``).join(", ");
}
function namedConnectors(binding) {
  if (binding.tracker.connector === "none") return `\`${binding.ci.forge_connector}\``;
  return `\`${binding.tracker.connector}\` and \`${binding.ci.forge_connector}\``;
}
function perDeveloperConnectors(binding) {
  return binding.product.per_developer_connectors.join(", ");
}
function perDeveloperClause(binding) {
  return binding.product.per_developer_connectors.length === 0 ? "" : `; ${perDeveloperConnectors(binding)} is configured per developer`;
}
function connectorsNote(binding) {
  const { tracker, ci } = binding;
  const hasTracker = tracker.connector !== "none";
  const connectors = [...hasTracker ? [tracker.name] : [], ci.forge, ...binding.product.per_developer_connectors].join(", ");
  const trackerNaming = hasTracker ? `the ${tracker.name} connector \`${tracker.connector}\` and ` : "";
  const trackerIds = hasTracker ? `\`mcp__${tracker.connector}__\u2026\`, ` : "";
  return `Connect your own MCP connectors (${connectors}) in Codex \u2014 the harness declares none. Name ${trackerNaming}the ${ci.forge} connector \`${ci.forge_connector}\` so their tool ids match the skills (${trackerIds}\`mcp__${ci.forge_connector}__\u2026\`)${perDeveloperClause(binding)}.`;
}
function reviewPanelLensAppendix(role, binding) {
  return `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "${role}"\` as a reviewer of the review panel. You never edit code and never run verification: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`.agent-runs/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names \u2014 {{role-skills}}.`;
}
function sessionKindRuns(binding) {
  return binding.tests.kinds.filter((kind) => kind.in_session === true || kind.captures === true).map((kind) => kind.run);
}
function developerHarnessRunsNote(binding) {
  const { harness_build: build2, harness_check: check2, harness_test: test } = binding.tests.verification;
  const commands = [build2, check2, test].filter((command) => command !== void 0).map((command) => `\`${command}\``);
  if (commands.length === 0) return "";
  const list = commands.length === 1 ? commands[0] : `${commands.slice(0, -1).join(", ")} and ${commands.at(-1)}`;
  const redRows = test === void 0 ? "" : `: a harness red row runs only through \`${test}\`, so that is how a harness green batch runs its red rows`;
  return ` In a batch of the \`harness\` environment you may also run ${list}${redRows}.`;
}
function allowedRunsList(runFile, packageTypecheck, kindRuns, extra = []) {
  return [runFile, packageTypecheck, ...kindRuns, ...extra].map((form) => `\`${form}\``).join(", ");
}
function renderCodexRoleAppendices(binding) {
  return {
    orchestrator: `## Platform notes (Codex)

- You run on the main thread as the orchestrator. Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` \u2208 {\`"developer"\`, \`"reviewer"\`, \`"reviewer-security"\`, \`"design-reviewer"\`, \`"finding-verifier"\`, \`"proposal-reviewer"\`, \`"revert-planner"\`, \`"deliverer"\`, \`"verify-runner"\`, \`"explore"\`} \u2014 never role-less. Use \`"reviewer"\` (one per touched environment) and \`"reviewer-security"\` for the review panel, \`"finding-verifier"\` for its one verifier per round, and \`"proposal-reviewer"\` for the proposal audit. Use \`"developer"\` once per entry and environment for its \`cycle\` launch (the contract, the red unit tests, every green batch in order, then the close work), and use it for fix-round batches. Use \`"verify-runner"\` for the verification, one per touched environment. The orchestrator body's loop names each launch. Use \`"explore"\` for the read-only broad-exploration step before planning (the equivalent of a built-in explorer): it reads across the repo and returns findings with \`file:line\`, never writing source or running verification. Use \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened, and \`"deliverer"\` for the delivery: when it replies \`blocked\`, run its handback and spawn a new deliverer. A sub-agent spawned without a role runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator (the most write-restricted policy). Wait with \`wait_agent\` and read the status block each sub-agent replies with, opening its report only when your role body \u203A Rules says, never any other inline chat text.
- When a high-risk developer replies \`intent -> <path>\`, it has stopped and is waiting: after judging the intent report, continue that **same** agent with \`followup_task\`, sending \`OK\` or your correction, then \`wait_agent\` again for its \`done\`/\`blocked\` reply. Never spawn a new developer to continue a pending intent.
- There is no \`AskUserQuestion\` tool: ask the user directly in chat and wait for the answer \u2014 the chat substitute for every skill that asks the user. From the issue to the final result of \`$task\`, the only question asked in chat is the relay of the destructive-command guard's deny in an attended session, as \`steps/plan.md\` of the orchestrator words it.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly when the protocol calls for one. The pipeline is invoked as \`$task\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Editing goes through \`apply_patch\`, and the source-write and verification hooks apply exactly as on Claude.
- ${connectorsNote(binding)}`,
    developer: `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "developer"\`, once per queue entry and environment, and continued with \`followup_task\` for the next launch. Write files with \`apply_patch\`. A PreToolUse hook allows only these scoped runs, each one simple command with no chaining: ${allowedRunsList(
      binding.tests.unit.run_file,
      binding.tests.verification.package_typecheck,
      sessionKindRuns(binding),
      [binding.ci.lint_files, binding.ci.format_files].filter((command) => command !== "none")
    )}. Whole suites, directories, shards and package test/e2e scripts are blocked. Scoped checks are feedback for you; the orchestrator runs the full verification gate.${developerHarnessRunsNote(binding)}
- In a \`cycle\` launch (the launch file's first line is \`cycle\`), follow the cycle mode file \`${CODEX_MODES_DIR}/developer/cycle.md\`: the contract (stubs throwing \`new Error('not implemented: <Symbol>')\`), the red unit tests committed with the \`red\` op, every green batch in order with the red files never edited (a PreToolUse hook blocks the files listed in the red lock file), then the close work when a close task is left.
- On a high-risk batch you reply \`intent -> <path>\` and stop; the orchestrator continues you with \`followup_task\` carrying \`OK\` or a correction, and you then proceed and reply \`done\` or \`blocked\`.
- In an artifact batch (the orchestrator's prompt says \`artifact batch\`), follow the artifact mode file \`${CODEX_MODES_DIR}/developer/artifact.md\`: write with \`apply_patch\` only the exploration note \`.agent-runs/explorations/<slug>.md\` and your report under \`.agent-runs/\`, never code, tests or any other path.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. \`apply_patch\` is the edit tool.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
    reviewer: reviewPanelLensAppendix("reviewer", binding),
    "proposal-reviewer": `## Platform notes (Codex)

- You are spawned with \`agent_type = "proposal-reviewer"\`. You never edit code or artifacts and never run verification: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only to \`.agent-runs/\`.
- You review the plan of an exploration note (a \`--- PROPOSAL REVIEW ---\` block in your prompt); every verification command stays forbidden.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
    "reviewer-security": reviewPanelLensAppendix("reviewer-security", binding),
    "design-reviewer": reviewPanelLensAppendix("design-reviewer", binding),
    "finding-verifier": `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "finding-verifier"\`, once per review round, for every finding to verify. You never edit code and never run verification or anything else that executes the code: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and verification commands. You may write only your report under \`.agent-runs/\`.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`log\`/\`show\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names \u2014 {{role-skills}}.`,
    "revert-planner": `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "revert-planner"\`, only when the block or pull request adds or modifies migration folders${binding.migrations.folder === "none" ? "" : ` under \`${binding.migrations.folder}\``}. Write with \`apply_patch\` only your report \`.agent-runs/revert_<change>.md\`: PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source (${sourceRootsList(binding)}) and every verification command, \`pnpm harness:build\` included.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here. Read-only \`git diff\`/\`show\`/\`ls-tree\`/\`merge-base\` are fine.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read directly the \`SKILL.md\` of each skill your digest's \`## Skills\` section names \u2014 {{role-skills}}.`,
    deliverer: `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "deliverer"\` to deliver a finished block. Write with \`apply_patch\` only under \`.agent-runs/\`: PreToolUse hooks block \`apply_patch\` writes outside it, shell writes to source (${sourceRootsList(binding)}) and every verification command; \`git add\`, \`git commit\` and \`git push\` pass.
- Run the watcher in the foreground in chunks, as your role body states: no shell command outlives your turn.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.
- Skills live under \`.codex/skills/\`; read the \`SKILL.md\` file directly. MCP tool ids match the skills when you name your own connectors ${namedConnectors(binding)}.`,
    explore: `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "explore"\` for a read-only broad-exploration step. Read with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines; never write source and never run verification (tests, typecheck, linters, builds) \u2014 PreToolUse hooks block \`apply_patch\` writes outside \`.agent-runs/\`, shell writes to source and every verification command. Return your findings as conclusions with \`file:line\`, and state the breadth you searched.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`,
    "verify-runner": `## Platform notes (Codex)

- You are spawned by the orchestrator with \`agent_type = "verify-runner"\` to run the verification of one block. Write with \`apply_patch\` only your report under \`.agent-runs/\`: PreToolUse hooks block \`apply_patch\` writes outside it and shell writes to source (${sourceRootsList(binding)}); verification commands pass.
- Run every command in the foreground: no shell command outlives your turn.
- File inspection with \`rg\`, \`cat\`, \`ls\`, \`find\` and shell pipelines is acceptable on Codex; the Claude-only prohibition on shell \`grep\`/\`cat\`/\`ls\` does not apply here.
- The repository root is \`$(git rev-parse --show-toplevel)\`; \`$CLAUDE_PROJECT_DIR\` does not exist on Codex.`
  };
}
function renderCodexAgentsAppendix(binding) {
  return `# AGENTS.md \u2014 ${binding.product.agents_title}

${productLine(binding)}

## Agent harness \u2014 main-thread bootstrap (Codex)

You are running on the main thread, which is the **orchestrator** role. Before doing any work, read \`.codex/agents/orchestrator.md\` \u2014 it is the full orchestrator Orchestration Protocol \u2014 and follow it step by step without skipping steps.

- Record the batch plan, write in chat only its one short plan-ready line, and proceed without waiting. From the issue to the final result of \`$task\`, the only question in chat is the relay of the destructive-command guard's deny in an attended session. There is no \`AskUserQuestion\` tool: where a skill asks the user outside that run (for example \`explore\`), ask in chat and wait for the answer.
- Delegate with the \`spawn_agent\` tool, ALWAYS passing \`agent_type\` \u2208 {\`"developer"\`, \`"reviewer"\`, \`"reviewer-security"\`, \`"design-reviewer"\`, \`"finding-verifier"\`, \`"proposal-reviewer"\`, \`"revert-planner"\`, \`"deliverer"\`, \`"verify-runner"\`, \`"explore"\`} \u2014 never role-less. Use \`"reviewer"\` (one per touched environment) and \`"reviewer-security"\` for the review panel, \`"finding-verifier"\` for its one verifier per round, and \`"proposal-reviewer"\` for the proposal audit. Use \`"developer"\` once per entry and environment for its \`cycle\` launch, and use it for fix-round batches. Use \`"verify-runner"\` for the verification, one per touched environment, \`"explore"\` for the read-only broad-exploration step before planning, \`"revert-planner"\` when the block adds or modifies migration folders and a pull request will be opened, and \`"deliverer"\` for the delivery. Continue a developer that replied \`intent -> <path>\` with \`followup_task\` to that same agent. A role-less sub-agent runs unrestricted, and the PreToolUse dispatcher treats a missing role as the orchestrator. Wait with \`wait_agent\` and read the status block each sub-agent replies with, opening its report only when the orchestrator body \u203A Rules says, never any other inline chat text.
- You never write source yourself: a PreToolUse hook blocks writes to ${sourceRootsList(binding)} on the main thread. Delegate every code change to the developer.
- The repository root is \`$(git rev-parse --show-toplevel)\` (\`$CLAUDE_PROJECT_DIR\` does not exist on Codex). Skills live under \`.codex/skills/\`; the pipeline is invoked as \`$task\`.
- Each role's model and reasoning effort are fixed in \`.codex/config.toml\` and \`.codex/agents/*.toml\`. Connect your own MCP connectors and name them ${namedConnectors(binding)} so their tool ids match the skills${perDeveloperClause(binding)}.

`;
}
var CODEX_REQUIRE_END_COMMAND = 'bash "$(git rev-parse --show-toplevel)/.agent-factory/core/hooks/require-end.sh"';
var CODEX_HOOKS_JSON = `{
	"hooks": {
		"PreToolUse": [
			{
				"matcher": "Bash",
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_DISPATCH_COMMAND)},
						"timeout": ${CODEX_DISPATCH_TIMEOUT},
						"statusMessage": "Evaluating Bash command against harness policy"
					}
				]
			},
			{
				"matcher": "apply_patch",
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_DISPATCH_COMMAND)},
						"timeout": ${CODEX_DISPATCH_TIMEOUT},
						"statusMessage": "Evaluating apply_patch target against harness policy"
					}
				]
			}
		],
		"Stop": [
			{
				"hooks": [
					{
						"type": "command",
						"command": ${JSON.stringify(CODEX_REQUIRE_END_COMMAND)}
					}
				]
			}
		]
	}
}
`;
function stripFrontmatter(text2) {
  if (!text2.startsWith("---\n")) return text2;
  const end = text2.indexOf("\n---\n", 4);
  if (end === -1) return text2;
  return text2.slice(end + 5).replace(/^\n+/, "");
}
function composeRoleInstructions(body, appendix) {
  return `${body.replace(/^\n+/, "").replace(/\s+$/, "")}

${appendix}
`;
}
function tomlString(value) {
  return `"${value.split("\\").join("\\\\").split('"').join('\\"')}"`;
}
function tomlMultiline(value) {
  return `'''
${value}'''`;
}
function buildCodexConfig(neutral, codex) {
  const lines = [];
  lines.push(`model = ${tomlString(codex.tiers[neutral.roles[CODEX_MAIN_AGENT].tier])}`);
  lines.push(`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[CODEX_MAIN_AGENT].effort])}`);
  lines.push("");
  lines.push("[agents]");
  lines.push(`max_depth = ${CODEX_AGENTS_MAX_DEPTH}`);
  for (const role of CODEX_AGENT_ROLES) {
    lines.push("");
    lines.push(`[agents.${role}]`);
    lines.push(`description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`);
    lines.push(`model = ${tomlString(codex.tiers[neutral.roles[role].tier])}`);
    lines.push(`model_reasoning_effort = ${tomlString(codex.effort[neutral.roles[role].effort])}`);
    lines.push(`config_file = "./agents/${role}.toml"`);
  }
  return `${lines.join("\n")}
`;
}
function listSkillsAsAlternatives(skills) {
  const quoted = skills.map((skill) => `\`${skill}\``);
  if (quoted.length <= 1) return quoted.join("");
  return `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}`;
}
function renderCodexAppendix(role, neutral, appendices) {
  const skills = neutral.roles[role].skills ?? [];
  return renderRoleBody(appendices[role], { "{{role-skills}}": listSkillsAsAlternatives(skills) });
}
function buildCodexRoleBody(role, neutral, repoRoot, binding, batch) {
  const body = renderRole(coreDirOf(repoRoot), role, binding, CODEX_ROLE_TOKENS, batch);
  const skills = neutral.roles[role].skills ?? [];
  return appendProjectSkills(body, renderProjectSkillsSection(repoRoot, skills, CODEX_SKILLS_DIR, binding));
}
function buildCodexAgentToml(role, neutral, codex, repoRoot, binding, appendices, batch) {
  const model = codex.tiers[neutral.roles[role].tier];
  const effort = codex.effort[neutral.roles[role].effort];
  const lines = [];
  const sandboxMode = CODEX_READ_ONLY_ROLES.includes(role) ? CODEX_READ_ONLY_SANDBOX_MODE : CODEX_SANDBOX_MODE;
  lines.push(`description = ${tomlString(CODEX_ROLE_DESCRIPTIONS[role])}`);
  lines.push(`model = ${tomlString(model)}`);
  lines.push(`model_reasoning_effort = ${tomlString(effort)}`);
  lines.push(`sandbox_mode = ${tomlString(sandboxMode)}`);
  if (role !== CODEX_MAIN_AGENT) {
    const body = buildCodexRoleBody(role, neutral, repoRoot, binding, batch);
    const instructions = composeRoleInstructions(body, renderCodexAppendix(role, neutral, appendices));
    lines.push(`developer_instructions = ${tomlMultiline(instructions)}`);
  }
  if (CODEX_NETWORK_ROLES.includes(role)) {
    lines.push("", "[sandbox_workspace_write]", "network_access = true");
  }
  return `${lines.join("\n")}
`;
}
function readTextOrEmpty(absPath) {
  return fs2.existsSync(absPath) ? readText(absPath) : "";
}
function loadNeutralRoles(repoRoot, binding) {
  assertSourceRootsDisjoint(repoRoot);
  const core = (0, import_yaml2.parse)(readText(path2.join(coreDirOf(repoRoot), "roles.yaml")));
  return withProjectHooks(withProjectRoleSkills(core, binding, repoRoot), binding);
}
function buildCodexManifest(repoRoot, binding = loadProjectBinding(repoRoot)) {
  const harnessDir = path2.join(repoRoot, "harness");
  const coreDir = coreDirOf(repoRoot);
  const neutral = loadNeutralRoles(repoRoot, binding);
  const codex = (0, import_yaml2.parse)(readText(path2.join(coreDir, "providers", "codex.yaml")));
  const appendices = renderCodexRoleAppendices(binding);
  const batch = batchSkillsContext(neutral, repoRoot, CODEX_SKILLS_DIR);
  const files = [];
  files.push({
    path: ".codex/config.toml",
    content: Buffer.from(buildCodexConfig(neutral, codex), "utf8")
  });
  for (const role of CODEX_AGENT_ROLES) {
    files.push({
      path: `.codex/agents/${role}.toml`,
      content: Buffer.from(buildCodexAgentToml(role, neutral, codex, repoRoot, binding, appendices, batch), "utf8")
    });
  }
  const orchestratorBody = buildCodexRoleBody(CODEX_MAIN_AGENT, neutral, repoRoot, binding, batch);
  files.push({
    path: ".codex/agents/orchestrator.md",
    content: Buffer.from(composeRoleInstructions(orchestratorBody, appendices.orchestrator), "utf8")
  });
  files.push(...buildModeFiles(coreDir, binding, CODEX_ROLE_TOKENS, CODEX_MODES_DIR, batch));
  files.push({
    path: ".codex/hooks.json",
    content: Buffer.from(CODEX_HOOKS_JSON, "utf8")
  });
  const dispatch = readText(path2.join(coreDir, "hooks", "codex-dispatch.sh"));
  assertCodexDispatchRunsGlobalHooks(
    readGlobalHooks(neutral, repoRoot).filter((name) => !neutral.project_hooks.has(name)),
    dispatch
  );
  files.push({
    path: ".codex/hooks/dispatch.sh",
    content: Buffer.from(renderCodexDispatch(dispatch, neutral), "utf8"),
    mode: CODEX_EXECUTABLE_MODE
  });
  const skillsRoots = skillRoots(repoRoot);
  const codexSkillTokens = skillTokens(codex, CODEX_ROLE_TOKENS);
  for (const name of listGeneratedSkills(skillsRoots)) {
    files.push(...buildSkillFiles(skillsRoots, name, CODEX_SKILLS_DIR, codexSkillTokens, binding, batch));
  }
  assertBatchesReferenced(batch.skills, batch.referenced);
  files.push({
    path: "AGENTS.md",
    content: Buffer.from(renderCodexAgentsAppendix(binding) + renderInstructions(harnessDir, binding), "utf8")
  });
  for (const app of ruleAppsFromBinding(binding)) {
    files.push({
      path: `apps/${app}/AGENTS.md`,
      content: Buffer.from(stripFrontmatter(renderRule(harnessDir, app, binding)), "utf8")
    });
  }
  files.push({
    path: ".gitignore",
    content: Buffer.from(applyGitignore(readTextOrEmpty(path2.join(repoRoot, ".gitignore"))), "utf8")
  });
  return {
    files,
    deletions: [],
    managedDirs: [".codex/agents", CODEX_MODES_DIR, ".codex/hooks", ".codex/skills"]
  };
}
function buildClaudeManifest(repoRoot, binding = loadProjectBinding(repoRoot)) {
  const harnessDir = path2.join(repoRoot, "harness");
  const coreDir = coreDirOf(repoRoot);
  const neutral = loadNeutralRoles(repoRoot, binding);
  const claude = {
    ...(0, import_yaml2.parse)(readText(path2.join(coreDir, "providers", "claude.yaml"))),
    project_hooks: neutral.project_hooks
  };
  const ruleApps = ruleAppsFromBinding(binding);
  const batch = batchSkillsContext(neutral, repoRoot, CLAUDE_SKILLS_DIR);
  const files = [];
  const roleTokens = claudeRoleTokens(claudeLaunchModels(neutral, claude));
  const builtinRoles = claude.builtin_roles ?? [];
  for (const role of AGENT_ROLES) {
    if (builtinRoles.includes(role)) continue;
    const frontmatter = buildAgentFrontmatter(role, neutral.roles[role], claude, repoRoot);
    const body = renderRole(coreDir, role, binding, roleTokens, batch);
    const skillsSection = renderProjectSkillsSection(repoRoot, neutral.roles[role].skills ?? [], CLAUDE_SKILLS_DIR, binding);
    files.push({
      path: `.claude/agents/${role}.md`,
      content: Buffer.from(frontmatter + appendProjectSkills(body, skillsSection), "utf8")
    });
  }
  files.push(...buildModeFiles(coreDir, binding, roleTokens, CLAUDE_MODES_DIR, batch));
  const skillsRoots = skillRoots(repoRoot);
  const claudeSkillTokens = skillTokens(claude, roleTokens);
  for (const name of listGeneratedSkills(skillsRoots)) {
    files.push(...buildSkillFiles(skillsRoots, name, CLAUDE_SKILLS_DIR, claudeSkillTokens, binding, batch));
  }
  assertBatchesReferenced(batch.skills, batch.referenced);
  for (const app of ruleApps) {
    files.push({
      path: `.claude/rules/${app}.md`,
      content: Buffer.from(renderRule(harnessDir, app, binding), "utf8")
    });
  }
  files.push({
    path: ".claude/settings.json",
    content: Buffer.from(
      buildSettings(
        neutral.roles,
        {
          globalHooks: readGlobalHooks(neutral, repoRoot),
          postHooks: readGlobalPostHooks(neutral, repoRoot),
          sessionHooks: readGlobalSessionHooks(neutral, repoRoot),
          handbackHooks: readGlobalHandbackHooks(neutral, repoRoot),
          startHooks: readGlobalStartHooks(neutral, repoRoot),
          stopHooks: readProjectStopHooks(neutral, repoRoot)
        },
        claude,
        binding
      ),
      "utf8"
    )
  });
  files.push({
    path: "CLAUDE.md",
    content: Buffer.from(renderClaudeInstructionsAppendix(binding) + renderInstructions(harnessDir, binding), "utf8")
  });
  files.push({
    path: ".gitattributes",
    content: Buffer.from(applyGitattributes(readTextOrEmpty(path2.join(repoRoot, ".gitattributes")), ruleApps), "utf8")
  });
  return {
    files,
    deletions: [".claude/commands", ".claude/hooks"],
    managedDirs: [".claude/agents", CLAUDE_MODES_DIR, ".claude/skills", ".claude/rules"]
  };
}
var GENERATED_CONVENTION_PATHS = [
  `${CLAUDE_SKILLS_DIR}/`,
  `${CODEX_SKILLS_DIR}/`,
  ".claude/rules/",
  "CLAUDE.md",
  "AGENTS.md",
  "harness/project.yaml"
];
function conventionSources(binding) {
  const docs = binding.environments.filter((environment) => environment.docs.conventions !== "none").map((environment) => path2.posix.join(environment.docs.path, environment.docs.conventions));
  const designConventions = binding.design?.conventions;
  const design = designConventions === void 0 || designConventions === "none" ? [] : [path2.posix.normalize(designConventions)];
  const linters = [binding.ci.lint_config ?? "none"].flat().filter((file) => file !== "none").map((file) => path2.posix.normalize(file));
  return [...docs, ...design, ...linters, ".agents/skills/"];
}
function declaredHarnessChecks(binding) {
  const { verification } = binding.tests;
  if (verification.harness === void 0) return [];
  const { checks } = environmentsWithHarness(binding).at(-1);
  const reduced = harnessCommandWithoutTest(verification);
  return reduced === void 0 ? checks : [...checks, reduced];
}
function buildAgentFactoryBinding(binding) {
  const output = {
    conventions: {
      sources: conventionSources(binding),
      generated: [...GENERATED_CONVENTION_PATHS, ...ruleAppsFromBinding(binding).map((app) => `apps/${app}/AGENTS.md`)]
    },
    code_roots: binding.code_roots,
    environments: binding.environments.map((environment) => ({
      id: environment.id,
      paths: environment.paths,
      unit_projects: environment.tests.unit_projects,
      checks: environment.checks
    })),
    harness_checks: declaredHarnessChecks(binding),
    tests: {
      unit: { files: binding.tests.unit.files, run_file: binding.tests.unit.run_file },
      support: binding.tests.support,
      ui_evidence_dir: binding.tests.ui_evidence_dir,
      kinds: binding.tests.kinds.map((kind) => ({
        id: kind.id,
        files: kind.files,
        dir: kind.dir,
        run: kind.run,
        checks: kind.checks,
        in_session: kind.in_session,
        captures: kind.captures
      })),
      verification: { package_typecheck: binding.tests.verification.package_typecheck }
    },
    ci: {
      base_branch: binding.ci.base_branch,
      main_branch: binding.ci.main_branch,
      lint_files: binding.ci.lint_files,
      format_files: binding.ci.format_files
    }
  };
  return `${JSON.stringify(output, null, "	")}
`;
}
function buildManifest(repoRoot) {
  const binding = loadProjectBinding(repoRoot);
  const claude = buildClaudeManifest(repoRoot, binding);
  const codex = buildCodexManifest(repoRoot, binding);
  return {
    files: [
      ...claude.files,
      ...codex.files,
      { path: ".agent-factory/binding.json", content: Buffer.from(buildAgentFactoryBinding(binding), "utf8") }
    ],
    deletions: [...claude.deletions, ...codex.deletions],
    managedDirs: [...claude.managedDirs, ...codex.managedDirs]
  };
}
function writeManifest(repoRoot, manifest) {
  for (const relDir of [...manifest.deletions, ...manifest.managedDirs]) {
    fs2.rmSync(path2.join(repoRoot, relDir), { recursive: true, force: true });
  }
  for (const file of manifest.files) {
    const abs = path2.join(repoRoot, file.path);
    fs2.mkdirSync(path2.dirname(abs), { recursive: true });
    fs2.writeFileSync(abs, file.content);
    if (file.mode !== void 0) fs2.chmodSync(abs, file.mode);
  }
}
function checkManifest(repoRoot, manifest) {
  const problems = [];
  for (const file of manifest.files) {
    const abs = path2.join(repoRoot, file.path);
    if (!fs2.existsSync(abs)) {
      problems.push(`missing: ${file.path}`);
      continue;
    }
    if (!fs2.readFileSync(abs).equals(file.content)) {
      problems.push(`differs: ${file.path}`);
    }
  }
  for (const relDir of manifest.deletions) {
    if (fs2.existsSync(path2.join(repoRoot, relDir))) {
      problems.push(`not retired: ${relDir}`);
    }
  }
  const expected = new Set(manifest.files.map((file) => file.path));
  for (const relDir of manifest.managedDirs) {
    const absDir = path2.join(repoRoot, relDir);
    if (!fs2.existsSync(absDir)) continue;
    for (const entry of readDirFiles(absDir, relDir)) {
      if (!expected.has(entry.path)) problems.push(`stale: ${entry.path}`);
    }
  }
  return problems;
}
var ENTRY_FILE_NAME = "build.mjs";
function isMain() {
  return process.argv[1] !== void 0 && import.meta.url === pathToFileURL(process.argv[1]).href && path2.basename(process.argv[1]) === ENTRY_FILE_NAME;
}
if (isMain()) {
  const repoRoot = repositoryRoot(process.cwd());
  const manifest = buildManifest(repoRoot);
  writeManifest(repoRoot, manifest);
  console.log(`harness:build -> ${manifest.files.length} files written, retired ${manifest.deletions.join(", ")}`);
}

// scripts/check/run-checks.mjs
import fs4 from "node:fs";
import path4 from "node:path";

// scripts/check/linter-exclusion.mjs
import fs3 from "node:fs";
import path3 from "node:path";
var ROOT_BIOME_CONFIGS = ["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"];
var EXCLUSION_ENTRY = /"!!?(?:\*\*\/)?\.agent-factory(?:\/\*\*)?"/;
function linterExclusionNotice(projectRoot) {
  const configFile = ROOT_BIOME_CONFIGS.find((file) => fs3.existsSync(path3.join(projectRoot, file)));
  if (configFile === void 0 || EXCLUSION_ENTRY.test(fs3.readFileSync(path3.join(projectRoot, configFile), "utf8"))) return void 0;
  return `harness:check notice -> ${configFile} does not exclude .agent-factory, and Biome 2.x stops on the templates in it: add "!.agent-factory" as the last entry of files.includes (with no files.includes: "files": { "includes": ["**", "!.agent-factory"] })`;
}

// scripts/check/run-checks.mjs
var SKILLS_DIR = ".agents/skills";
var YAML_EXTENSION = ".yaml";
var MANIFEST_LINE = /^([0-9a-f]{64}) {2}(.+)$/;
var PATH_SEPARATOR = "/";
var SKILL_FILE = "SKILL.md";
var FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
var DESCRIPTION_KEY_LINE = /^description:/;
var QUOTED_OR_BLOCK_SCALAR_INDICATORS = ['"', "'", "|", ">"];
var INLINE_COMMENT_MARKER = /[ \t]#/;
var COMMENT_INDICATOR = "#";
var LEADING_NODE_PROPERTIES = /^(?:[!&]\S*[ \t]+)+/;
var DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE = 'description is an unquoted plain scalar containing " #"; YAML drops the rest as a comment \u2014 quote it or use a ">" block scalar';
function readManifestHashes(manifestFile) {
  return new Map(
    fs4.readFileSync(manifestFile, "utf8").split("\n").map((line) => line.match(MANIFEST_LINE)).filter((match) => match !== null).map((match) => [match[2], match[1]])
  );
}
function checkCoreManifest(projectRoot) {
  const installedDir = path4.join(projectRoot, INSTALLED_CORE_DIR);
  if (!fs4.existsSync(installedDir)) return [];
  const manifestFile = path4.join(projectRoot, CORE_MANIFEST_FILE);
  if (!fs4.existsSync(manifestFile)) return [`${CORE_MANIFEST_FILE} is missing`];
  const expected = readManifestHashes(manifestFile);
  const actual = readCoreHashes(projectRoot);
  const problems = [];
  for (const [file, hash] of expected) {
    if (!actual.has(file)) problems.push(`${INSTALLED_CORE_DIR}/${file} is missing but ${CORE_MANIFEST_FILE} lists it`);
    else if (actual.get(file) !== hash) problems.push(`${INSTALLED_CORE_DIR}/${file} differs from ${CORE_MANIFEST_FILE}`);
  }
  for (const file of actual.keys()) {
    if (!expected.has(file)) problems.push(`${INSTALLED_CORE_DIR}/${file} is not listed in ${CORE_MANIFEST_FILE}`);
  }
  return problems;
}
function isIndentedOrBlank(line) {
  return line.trim() === "" || /^[ \t]/.test(line);
}
function isFullLineComment(line) {
  return line.trim().startsWith(COMMENT_INDICATOR);
}
function endsPlainScalar(line) {
  return !isIndentedOrBlank(line) || isFullLineComment(line);
}
function rawDescriptionFragments(frontmatterBlock) {
  const lines = frontmatterBlock.split(/\r?\n/);
  const keyIndex = lines.findIndex((line) => DESCRIPTION_KEY_LINE.test(line));
  if (keyIndex < 0) return [];
  const firstValue = lines[keyIndex].replace(DESCRIPTION_KEY_LINE, " ");
  const afterKey = lines.slice(keyIndex + 1);
  const continuationEnd = afterKey.findIndex(endsPlainScalar);
  const continuation = continuationEnd < 0 ? afterKey : afterKey.slice(0, continuationEnd);
  return [firstValue, ...continuation].filter((fragment) => fragment.trim() !== "");
}
function withoutNodeProperties(fragment) {
  return fragment.trim().replace(LEADING_NODE_PROPERTIES, "");
}
function isQuotedOrBlockScalar(firstFragment) {
  return QUOTED_OR_BLOCK_SCALAR_INDICATORS.includes(withoutNodeProperties(firstFragment)[0]);
}
function isDescriptionTruncatedByComment(frontmatterBlock) {
  const fragments = rawDescriptionFragments(frontmatterBlock);
  if (fragments.length === 0 || isQuotedOrBlockScalar(fragments[0])) return false;
  return fragments.some((fragment) => INLINE_COMMENT_MARKER.test(fragment));
}
function skillFileOf(skillsDir, name) {
  return path4.join(skillsDir, name, SKILL_FILE);
}
function hasTruncatedDescription(skillFile) {
  const frontmatter = fs4.readFileSync(skillFile, "utf8").match(FRONTMATTER_BLOCK);
  return frontmatter !== null && isDescriptionTruncatedByComment(frontmatter[1]);
}
function findSkillDescriptionProblems(skillsDir) {
  if (!fs4.existsSync(skillsDir)) return [];
  return fs4.readdirSync(skillsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().filter((name) => fs4.existsSync(skillFileOf(skillsDir, name)) && hasTruncatedDescription(skillFileOf(skillsDir, name))).map((name) => `${name}/${SKILL_FILE}: ${DESCRIPTION_TRUNCATED_BY_COMMENT_MESSAGE}`);
}
var CORE_LAYOUT_PATHS = /* @__PURE__ */ new Set([
  "roles/",
  "skills/",
  "hooks/",
  "scripts/",
  "providers/",
  "templates/",
  "bin/",
  "docs/",
  "roles.yaml",
  "README.md",
  "package.json",
  "biome.json",
  "tsconfig.json"
]);
function isCoreLayoutPath(term) {
  return CORE_LAYOUT_PATHS.has(term.startsWith("./") ? term.slice(2) : term);
}
function isRootPath(term) {
  return term === "." || term === "./";
}
function projectTermsOf(binding) {
  const environmentTerms = binding.environments.flatMap((environment) => [...environment.paths, environment.docs.path]).filter((term) => !isCoreLayoutPath(term) && !isRootPath(term));
  return [.../* @__PURE__ */ new Set([binding.product.name, binding.tracker.issue_prefix, binding.tracker.name, ...environmentTerms])];
}
function toolchainTermsOf(binding) {
  return [binding.toolchain.package_manager, binding.toolchain.unit_test_runner];
}
function markdownFilesUnder(repoRoot, relativeDir) {
  return markdownFilesIn(path4.join(repoRoot, relativeDir)).map((entry) => path4.posix.join(relativeDir, entry.path));
}
function coreLayout(repoRoot) {
  const coreDir = path4.relative(repoRoot, coreDirOf(repoRoot)).split(path4.sep).join(PATH_SEPARATOR);
  return {
    skills: path4.posix.join(coreDir, "skills"),
    roles: path4.posix.join(coreDir, "roles"),
    providers: path4.posix.join(coreDir, "providers")
  };
}
function providerFiles(repoRoot, providersDir) {
  const dir = path4.join(repoRoot, providersDir);
  if (!fs4.existsSync(dir)) return [];
  return fs4.readdirSync(dir).filter((entry) => entry.endsWith(YAML_EXTENSION)).sort().map((entry) => path4.posix.join(providersDir, entry));
}
function genericTextFiles(repoRoot, layout) {
  const markdownFiles = coreTextDirectories(layout.roles, layout.skills, path4.posix.join).flatMap((dir) => markdownFilesUnder(repoRoot, dir));
  return [...markdownFiles, ...providerFiles(repoRoot, layout.providers)];
}
function escapeRegExp2(text2) {
  return text2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function pathTermMatcher(term) {
  const pathPattern = new RegExp(`${escapeRegExp2(term.slice(0, -PATH_SEPARATOR.length))}(?![\\w-])`);
  return (line) => pathPattern.test(line);
}
function termMatcher(term, productName) {
  if (term.endsWith(PATH_SEPARATOR)) return pathTermMatcher(term);
  if (term !== productName) return (line) => line.includes(term);
  const lowerCaseTerm = term.toLowerCase();
  return (line) => line.toLowerCase().includes(lowerCaseTerm);
}
function wholeWordMatcher(term) {
  const wordPattern = new RegExp(`(?<!\\w)${escapeRegExp2(term)}(?!\\w)`);
  return (line) => wordPattern.test(line);
}
function findGenericTextProblems(repoRoot, binding) {
  const layout = coreLayout(repoRoot);
  const projectMatchers = projectTermsOf(binding).map((term) => ({ kind: "project", term, matches: termMatcher(term, binding.product.name) }));
  const toolchainMatchers = toolchainTermsOf(binding).map((term) => ({ kind: "toolchain", term, matches: wholeWordMatcher(term) }));
  return genericTextFiles(repoRoot, layout).flatMap((file) => {
    const matchers = file.startsWith(`${layout.roles}${PATH_SEPARATOR}`) ? [...projectMatchers, ...toolchainMatchers] : projectMatchers;
    return fs4.readFileSync(path4.join(repoRoot, file), "utf8").split(/\r?\n/).flatMap(
      (line, index) => matchers.filter(({ matches }) => matches(line)).map(({ kind, term }) => `${file}:${index + 1}: names ${kind} term "${term}"`)
    );
  });
}
function runChecks(repoRoot, { log: log2 = console.log, error = console.error } = {}) {
  const layout = coreLayout(repoRoot);
  const coreProblems = checkCoreManifest(repoRoot);
  if (coreProblems.length > 0) {
    error(`harness:check found ${INSTALLED_CORE_DIR}/ out of step with ${CORE_MANIFEST_FILE}:`);
    for (const problem of coreProblems) error(`  - ${problem}`);
    error("Run `npx github:alex129/agent-factory update <the tag in .agent-factory/version>` to restore the core.");
    return false;
  }
  const unresolved = checkBindingPlaceholders(repoRoot, loadProjectBinding(repoRoot));
  if (unresolved.length > 0) {
    error("harness:check found project keys the core text uses that harness/project.yaml lacks:");
    for (const problem of unresolved) error(`  - ${problem}`);
    return false;
  }
  const manifest = buildManifest(repoRoot);
  const problems = checkManifest(repoRoot, manifest);
  if (problems.length > 0) {
    error("harness:check found drift between harness/ source and generated files:");
    for (const problem of problems) error(`  - ${problem}`);
    error("Run `pnpm harness:build` and commit the regenerated files.");
    return false;
  }
  log2(`harness:check ok -> ${manifest.files.length} generated files match harness/ source`);
  const descriptionProblems = [layout.skills, SKILLS_DIR].flatMap((dir) => findSkillDescriptionProblems(path4.join(repoRoot, dir)));
  if (descriptionProblems.length > 0) {
    error(`harness:check found skill descriptions YAML truncates under ${SKILLS_DIR}/:`);
    for (const problem of descriptionProblems) error(`  - ${problem}`);
    return false;
  }
  log2(`harness:check ok -> no skill description under ${SKILLS_DIR}/ is truncated by " #"`);
  if (!checkGenericText(repoRoot, layout, { log: log2, error })) return false;
  const notice = linterExclusionNotice(repoRoot);
  if (notice !== void 0) log2(notice);
  return true;
}
function checkGenericText(repoRoot, layout, { log: log2, error }) {
  const genericTextProblems = findGenericTextProblems(repoRoot, loadProjectBinding(repoRoot));
  if (genericTextProblems.length > 0) {
    error(
      `harness:check found project terms in generic text under ${layout.roles}/, the process skills and ${layout.providers}/, or toolchain terms under ${layout.roles}/:`
    );
    for (const problem of genericTextProblems) error(`  - ${problem}`);
    error("Name each value with a `{{project:<key>}}` token resolved from harness/project.yaml.");
    return false;
  }
  log2(
    `harness:check ok -> no generic text under ${layout.roles}/, the process skills or ${layout.providers}/ names a project term, and none under ${layout.roles}/ names a toolchain term`
  );
  return true;
}

// bin/reporter.ts
import { styleText as styleText3 } from "node:util";

// node_modules/.pnpm/@clack+core@1.6.0/node_modules/@clack/core/dist/index.mjs
import { styleText } from "node:util";
import { stdout, stdin } from "node:process";
import * as f$1 from "node:readline";
import f__default from "node:readline";

// node_modules/.pnpm/fast-string-truncated-width@3.0.3/node_modules/fast-string-truncated-width/dist/utils.js
var getCodePointsLength = /* @__PURE__ */ (() => {
  const SURROGATE_PAIR_RE = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
  return (input) => {
    let surrogatePairsNr = 0;
    SURROGATE_PAIR_RE.lastIndex = 0;
    while (SURROGATE_PAIR_RE.test(input)) {
      surrogatePairsNr += 1;
    }
    return input.length - surrogatePairsNr;
  };
})();
var isFullWidth = (x) => {
  return x === 12288 || x >= 65281 && x <= 65376 || x >= 65504 && x <= 65510;
};
var isWideNotCJKTNotEmoji = (x) => {
  return x === 8987 || x === 9001 || x >= 12272 && x <= 12287 || x >= 12289 && x <= 12350 || x >= 12441 && x <= 12543 || x >= 12549 && x <= 12591 || x >= 12593 && x <= 12686 || x >= 12688 && x <= 12771 || x >= 12783 && x <= 12830 || x >= 12832 && x <= 12871 || x >= 12880 && x <= 19903 || x >= 65040 && x <= 65049 || x >= 65072 && x <= 65106 || x >= 65108 && x <= 65126 || x >= 65128 && x <= 65131 || x >= 127488 && x <= 127490 || x >= 127504 && x <= 127547 || x >= 127552 && x <= 127560 || x >= 131072 && x <= 196605 || x >= 196608 && x <= 262141;
};

// node_modules/.pnpm/fast-string-truncated-width@3.0.3/node_modules/fast-string-truncated-width/dist/index.js
var ANSI_RE = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]|\u001b\]8;[^;]*;.*?(?:\u0007|\u001b\u005c)/y;
var CONTROL_RE = /[\x00-\x08\x0A-\x1F\x7F-\x9F]{1,1000}/y;
var CJKT_WIDE_RE = /(?:(?![\uFF61-\uFF9F\uFF00-\uFFEF])[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Tangut}]){1,1000}/yu;
var TAB_RE = /\t{1,1000}/y;
var EMOJI_RE = new RegExp("[\\u{1F1E6}-\\u{1F1FF}]{2}|\\u{1F3F4}[\\u{E0061}-\\u{E007A}]{2}[\\u{E0030}-\\u{E0039}\\u{E0061}-\\u{E007A}]{1,3}\\u{E007F}|(?:\\p{Emoji}\\uFE0F\\u20E3?|\\p{Emoji_Modifier_Base}\\p{Emoji_Modifier}?|\\p{Emoji_Presentation})(?:\\u200D(?:\\p{Emoji_Modifier_Base}\\p{Emoji_Modifier}?|\\p{Emoji_Presentation}|\\p{Emoji}\\uFE0F\\u20E3?))*", "yu");
var LATIN_RE = /(?:[\x20-\x7E\xA0-\xFF](?!\uFE0F)){1,1000}/y;
var MODIFIER_RE = new RegExp("\\p{M}+", "gu");
var NO_TRUNCATION = { limit: Infinity, ellipsis: "" };
var getStringTruncatedWidth = (input, truncationOptions = {}, widthOptions = {}) => {
  const LIMIT = truncationOptions.limit ?? Infinity;
  const ELLIPSIS = truncationOptions.ellipsis ?? "";
  const ELLIPSIS_WIDTH = truncationOptions?.ellipsisWidth ?? (ELLIPSIS ? getStringTruncatedWidth(ELLIPSIS, NO_TRUNCATION, widthOptions).width : 0);
  const ANSI_WIDTH = 0;
  const CONTROL_WIDTH = widthOptions.controlWidth ?? 0;
  const TAB_WIDTH = widthOptions.tabWidth ?? 8;
  const EMOJI_WIDTH = widthOptions.emojiWidth ?? 2;
  const FULL_WIDTH_WIDTH = 2;
  const REGULAR_WIDTH = widthOptions.regularWidth ?? 1;
  const WIDE_WIDTH = widthOptions.wideWidth ?? FULL_WIDTH_WIDTH;
  const PARSE_BLOCKS = [
    [LATIN_RE, REGULAR_WIDTH],
    [ANSI_RE, ANSI_WIDTH],
    [CONTROL_RE, CONTROL_WIDTH],
    [TAB_RE, TAB_WIDTH],
    [EMOJI_RE, EMOJI_WIDTH],
    [CJKT_WIDE_RE, WIDE_WIDTH]
  ];
  let indexPrev = 0;
  let index = 0;
  let length = input.length;
  let lengthExtra = 0;
  let truncationEnabled = false;
  let truncationIndex = length;
  let truncationLimit = Math.max(0, LIMIT - ELLIPSIS_WIDTH);
  let unmatchedStart = 0;
  let unmatchedEnd = 0;
  let width = 0;
  let widthExtra = 0;
  outer: while (true) {
    if (unmatchedEnd > unmatchedStart || index >= length && index > indexPrev) {
      const unmatched = input.slice(unmatchedStart, unmatchedEnd) || input.slice(indexPrev, index);
      lengthExtra = 0;
      for (const char of unmatched.replaceAll(MODIFIER_RE, "")) {
        const codePoint = char.codePointAt(0) || 0;
        if (isFullWidth(codePoint)) {
          widthExtra = FULL_WIDTH_WIDTH;
        } else if (isWideNotCJKTNotEmoji(codePoint)) {
          widthExtra = WIDE_WIDTH;
        } else {
          widthExtra = REGULAR_WIDTH;
        }
        if (width + widthExtra > truncationLimit) {
          truncationIndex = Math.min(truncationIndex, Math.max(unmatchedStart, indexPrev) + lengthExtra);
        }
        if (width + widthExtra > LIMIT) {
          truncationEnabled = true;
          break outer;
        }
        lengthExtra += char.length;
        width += widthExtra;
      }
      unmatchedStart = unmatchedEnd = 0;
    }
    if (index >= length) {
      break outer;
    }
    for (let i2 = 0, l = PARSE_BLOCKS.length; i2 < l; i2++) {
      const [BLOCK_RE, BLOCK_WIDTH] = PARSE_BLOCKS[i2];
      BLOCK_RE.lastIndex = index;
      if (BLOCK_RE.test(input)) {
        lengthExtra = BLOCK_RE === CJKT_WIDE_RE ? getCodePointsLength(input.slice(index, BLOCK_RE.lastIndex)) : BLOCK_RE === EMOJI_RE ? 1 : BLOCK_RE.lastIndex - index;
        widthExtra = lengthExtra * BLOCK_WIDTH;
        if (width + widthExtra > truncationLimit) {
          truncationIndex = Math.min(truncationIndex, index + Math.floor((truncationLimit - width) / BLOCK_WIDTH));
        }
        if (width + widthExtra > LIMIT) {
          truncationEnabled = true;
          break outer;
        }
        width += widthExtra;
        unmatchedStart = indexPrev;
        unmatchedEnd = index;
        index = indexPrev = BLOCK_RE.lastIndex;
        continue outer;
      }
    }
    index += 1;
  }
  return {
    width: truncationEnabled ? truncationLimit : width,
    index: truncationEnabled ? truncationIndex : length,
    truncated: truncationEnabled,
    ellipsed: truncationEnabled && LIMIT >= ELLIPSIS_WIDTH
  };
};
var dist_default = getStringTruncatedWidth;

// node_modules/.pnpm/fast-string-width@3.0.2/node_modules/fast-string-width/dist/index.js
var NO_TRUNCATION2 = {
  limit: Infinity,
  ellipsis: "",
  ellipsisWidth: 0
};
var fastStringWidth = (input, options = {}) => {
  return dist_default(input, NO_TRUNCATION2, options).width;
};
var dist_default2 = fastStringWidth;

// node_modules/.pnpm/fast-wrap-ansi@0.2.4/node_modules/fast-wrap-ansi/lib/main.js
var ESC = "\x1B";
var CSI = "\x9B";
var END_CODE = 39;
var ANSI_ESCAPE_BELL = "\x07";
var ANSI_CSI = "[";
var ANSI_OSC = "]";
var ANSI_SGR_TERMINATOR = "m";
var ANSI_ESCAPE_LINK = `${ANSI_OSC}8;;`;
var GROUP_REGEX = new RegExp(`(?:\\${ANSI_CSI}(?<code>\\d+)m|\\${ANSI_ESCAPE_LINK}(?<uri>[^${ANSI_ESCAPE_BELL}]*)${ANSI_ESCAPE_BELL})`, "y");
var ESC_REGEX = new RegExp(`[${ESC}${CSI}
]`, "g");
var getClosingCode = (openingCode) => {
  if (openingCode >= 30 && openingCode <= 37)
    return 39;
  if (openingCode >= 90 && openingCode <= 97)
    return 39;
  if (openingCode >= 40 && openingCode <= 47)
    return 49;
  if (openingCode >= 100 && openingCode <= 107)
    return 49;
  if (openingCode === 1 || openingCode === 2)
    return 22;
  if (openingCode === 3)
    return 23;
  if (openingCode === 4)
    return 24;
  if (openingCode === 7)
    return 27;
  if (openingCode === 8)
    return 28;
  if (openingCode === 9)
    return 29;
  if (openingCode === 0)
    return 0;
  return void 0;
};
var wrapAnsiCode = (code) => `${ESC}${ANSI_CSI}${code}${ANSI_SGR_TERMINATOR}`;
var wrapAnsiHyperlink = (url) => `${ESC}${ANSI_ESCAPE_LINK}${url}${ANSI_ESCAPE_BELL}`;
var hasSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function";
var segmenter = hasSegmenter ? new Intl.Segmenter() : void 0;
var NON_ASCII_REGEX = new RegExp("\\P{ASCII}", "u");
var wrapWord = (rows, word, columns) => {
  const characters = (segmenter && NON_ASCII_REGEX.test(word) ? Array.from(segmenter.segment(word), (segment) => segment.segment) : word)[Symbol.iterator]();
  let isInsideEscape = false;
  let isInsideLinkEscape = false;
  let lastRow = rows.at(-1);
  let visible = lastRow === void 0 ? 0 : dist_default2(lastRow);
  let currentCharacter = characters.next();
  let nextCharacter = characters.next();
  let rawCharacterIndex = 0;
  while (!currentCharacter.done) {
    const character = currentCharacter.value;
    const characterLength = dist_default2(character);
    if (visible + characterLength <= columns) {
      rows[rows.length - 1] += character;
    } else {
      rows.push(character);
      visible = 0;
    }
    if (character === ESC || character === CSI) {
      isInsideEscape = true;
      isInsideLinkEscape = word.startsWith(ANSI_ESCAPE_LINK, rawCharacterIndex + 1);
    }
    if (isInsideEscape) {
      if (isInsideLinkEscape) {
        if (character === ANSI_ESCAPE_BELL) {
          isInsideEscape = false;
          isInsideLinkEscape = false;
        }
      } else if (character[0] === ANSI_SGR_TERMINATOR) {
        isInsideEscape = false;
      }
    } else {
      visible += characterLength;
      if (visible === columns && !nextCharacter.done) {
        rows.push("");
        visible = 0;
      }
    }
    currentCharacter = nextCharacter;
    nextCharacter = characters.next();
    rawCharacterIndex += character.length;
  }
  lastRow = rows.at(-1);
  if (!visible && lastRow !== void 0 && lastRow.length && rows.length > 1) {
    rows[rows.length - 2] += rows.pop();
  }
};
var NON_PRINTABLE_ASCII_REGEX = /[^\x20-\x7E]/;
var stringVisibleTrimSpacesRight = (string) => {
  if (!NON_PRINTABLE_ASCII_REGEX.test(string)) {
    let end = string.length;
    while (end && string.charCodeAt(end - 1) === 32) {
      end--;
    }
    return end === string.length ? string : string.slice(0, end);
  }
  const words = string.split(" ");
  let last = words.length;
  while (last) {
    if (dist_default2(words[last - 1])) {
      break;
    }
    last--;
  }
  if (last === words.length) {
    return string;
  }
  return words.slice(0, last).join(" ") + words.slice(last).join("");
};
var exec = (string, columns, options = {}) => {
  if (options.trim !== false && string.trim() === "") {
    return "";
  }
  let returnValue = "";
  let escapeCode;
  let escapeUrl;
  const words = string.split(" ");
  let rows = [""];
  let rowLength = 0;
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (options.trim !== false) {
      const row = rows.at(-1) ?? "";
      const trimmed = row.trimStart();
      if (row.length !== trimmed.length) {
        rows[rows.length - 1] = trimmed;
        rowLength = dist_default2(trimmed);
      }
    }
    if (index !== 0) {
      if (rowLength >= columns && (options.wordWrap === false || options.trim === false)) {
        rows.push("");
        rowLength = 0;
      }
      if (rowLength || options.trim === false) {
        rows[rows.length - 1] += " ";
        rowLength++;
      }
    }
    const wordLength = dist_default2(word);
    if (options.hard && wordLength > columns) {
      const remainingColumns = columns - rowLength;
      const breaksStartingThisLine = 1 + Math.floor((wordLength - remainingColumns - 1) / columns);
      const breaksStartingNextLine = Math.floor((wordLength - 1) / columns);
      if (breaksStartingNextLine < breaksStartingThisLine) {
        rows.push("");
      }
      wrapWord(rows, word, columns);
      rowLength = dist_default2(rows.at(-1) ?? "");
      continue;
    }
    if (rowLength + wordLength > columns && rowLength && wordLength) {
      if (options.wordWrap === false && rowLength < columns) {
        wrapWord(rows, word, columns);
        rowLength = dist_default2(rows.at(-1) ?? "");
        continue;
      }
      rows.push("");
      rowLength = 0;
    }
    if (rowLength + wordLength > columns && options.wordWrap === false) {
      wrapWord(rows, word, columns);
      rowLength = dist_default2(rows.at(-1) ?? "");
      continue;
    }
    rows[rows.length - 1] += word;
    rowLength += wordLength;
  }
  if (options.trim !== false) {
    rows = rows.map((row) => stringVisibleTrimSpacesRight(row));
  }
  const preString = rows.join("\n");
  const length = preString.length;
  const close = () => {
    if (escapeUrl) {
      returnValue += wrapAnsiHyperlink("");
    }
    const closingCode = escapeCode ? getClosingCode(escapeCode) : void 0;
    if (escapeCode && closingCode) {
      returnValue += wrapAnsiCode(closingCode);
    }
  };
  const reopen = () => {
    if (escapeCode && getClosingCode(escapeCode)) {
      returnValue += wrapAnsiCode(escapeCode);
    }
    if (escapeUrl) {
      returnValue += wrapAnsiHyperlink(escapeUrl);
    }
  };
  let i2 = 0;
  while (i2 < length) {
    ESC_REGEX.lastIndex = i2;
    const special = ESC_REGEX.exec(preString);
    if (special === null) {
      returnValue += preString.slice(i2);
      break;
    }
    const index = special.index;
    if (index > i2) {
      returnValue += preString.slice(i2, index);
      if (preString[index] === "\n") {
        close();
      }
    }
    const character = preString[index];
    returnValue += character;
    if (character === "\n") {
      if (preString[index + 1] === "\n") {
        close();
      } else {
        reopen();
      }
      i2 = index + 1;
      continue;
    }
    let end = index;
    GROUP_REGEX.lastIndex = index + 1;
    const groupsResult = GROUP_REGEX.exec(preString);
    if (groupsResult) {
      const groups = groupsResult.groups;
      if (groups?.code !== void 0) {
        const code = Number.parseFloat(groups.code);
        escapeCode = code === END_CODE ? void 0 : code;
      } else if (groups?.uri !== void 0) {
        escapeUrl = groups.uri.length === 0 ? void 0 : groups.uri;
      }
      returnValue += groupsResult[0];
      end += groupsResult[0].length;
    }
    if (preString[end + 1] === "\n") {
      close();
    }
    i2 = end + 1;
  }
  return returnValue;
};
var CRLF_OR_LF = /\r?\n/;
function wrapAnsi(string, columns, options) {
  return String(string).normalize().split(CRLF_OR_LF).map((line) => exec(line, columns, options)).join("\n");
}

// node_modules/.pnpm/sisteransi@2.0.1/node_modules/sisteransi/dist/index.js
var ESC2 = "\x1B";
var CSI2 = `${ESC2}[`;
var cursor = {
  to(x, y) {
    if (y === void 0)
      return `${CSI2}${x + 1}G`;
    return `${CSI2}${y + 1};${x + 1}H`;
  },
  move(x, y) {
    let ret = "";
    if (x < 0)
      ret += `${CSI2}${-x}D`;
    else if (x > 0)
      ret += `${CSI2}${x}C`;
    if (y < 0)
      ret += `${CSI2}${-y}A`;
    else if (y > 0)
      ret += `${CSI2}${y}B`;
    return ret;
  },
  up: (count = 1) => count === 0 ? "" : `${CSI2}${count}A`,
  down: (count = 1) => count === 0 ? "" : `${CSI2}${count}B`,
  forward: (count = 1) => count === 0 ? "" : `${CSI2}${count}C`,
  backward: (count = 1) => count === 0 ? "" : `${CSI2}${count}D`,
  nextLine: (count = 1) => `${CSI2}E`.repeat(count),
  prevLine: (count = 1) => `${CSI2}F`.repeat(count),
  left: `${CSI2}G`,
  hide: `${CSI2}?25l`,
  show: `${CSI2}?25h`,
  save: `${ESC2}7`,
  restore: `${ESC2}8`
};
var erase = {
  screen: `${CSI2}2J`,
  up: (count = 1) => `${CSI2}1J`.repeat(count),
  down: (count = 1) => `${CSI2}J`.repeat(count),
  line: `${CSI2}2K`,
  lineEnd: `${CSI2}K`,
  lineStart: `${CSI2}1K`,
  lines(count) {
    let clear2 = "";
    for (let i2 = 0; i2 < count; i2++)
      clear2 += this.line + (i2 < count - 1 ? cursor.up() : "");
    if (count)
      clear2 += cursor.left;
    return clear2;
  }
};
var clear = {
  screen: `${ESC2}c`
};

// node_modules/.pnpm/@clack+core@1.6.0/node_modules/@clack/core/dist/index.mjs
import { ReadStream } from "node:tty";
function findCursor(o, s, l) {
  if (!l.some((r2) => !r2.disabled))
    return o;
  const t2 = o + s, n3 = Math.max(l.length - 1, 0), e = t2 < 0 ? n3 : t2 > n3 ? 0 : t2;
  return l[e]?.disabled ? findCursor(e, s < 0 ? -1 : 1, l) : e;
}
var a$1 = ["up", "down", "left", "right", "space", "enter", "cancel"];
var t = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
var settings = {
  actions: new Set(a$1),
  aliases: /* @__PURE__ */ new Map([
    // vim support
    ["k", "up"],
    ["j", "down"],
    ["h", "left"],
    ["l", "right"],
    ["", "cancel"],
    // opinionated defaults!
    ["escape", "cancel"]
  ]),
  messages: {
    cancel: "Canceled",
    error: "Something went wrong"
  },
  withGuide: true,
  accessible: void 0,
  date: {
    monthNames: [...t],
    messages: {
      required: "Please enter a valid date",
      invalidMonth: "There are only 12 months in a year",
      invalidDay: (n3, e) => `There are only ${n3} days in ${e}`,
      afterMin: (n3) => `Date must be on or after ${n3.toISOString().slice(0, 10)}`,
      beforeMax: (n3) => `Date must be on or before ${n3.toISOString().slice(0, 10)}`
    }
  }
};
function isAccessible(n3) {
  if (n3 !== void 0) return n3;
  if (settings.accessible !== void 0) return settings.accessible;
  const e = process.env.ACCESSIBLE;
  return e !== void 0 && e !== "" && e !== "0" && e !== "false";
}
function isActionKey(n3, e) {
  if (typeof n3 == "string")
    return settings.aliases.get(n3) === e;
  for (const s of n3)
    if (s !== void 0 && isActionKey(s, e))
      return true;
  return false;
}
function diffLines(i2, s) {
  if (i2 === s) return;
  const e = i2.split(`
`), t2 = s.split(`
`), r2 = Math.max(e.length, t2.length), f = [];
  for (let n3 = 0; n3 < r2; n3++)
    e[n3] !== t2[n3] && f.push(n3);
  return {
    lines: f,
    numLinesBefore: e.length,
    numLinesAfter: t2.length,
    numLines: r2
  };
}
var R = globalThis.process.platform.startsWith("win");
var CANCEL_SYMBOL = /* @__PURE__ */ Symbol("clack:cancel");
function isCancel(e) {
  return e === CANCEL_SYMBOL;
}
function setRawMode(e, r2) {
  const o = e;
  o.isTTY && o.setRawMode(r2);
}
function block({
  input: e = stdin,
  output: r2 = stdout,
  overwrite: o = true,
  hideCursor: n3 = true
} = {}) {
  const s = f$1.createInterface({
    input: e,
    output: r2,
    prompt: "",
    tabSize: 1
  });
  f$1.emitKeypressEvents(e, s), e instanceof ReadStream && e.isTTY && e.setRawMode(true);
  const t2 = (l, { name: i2, sequence: p }) => {
    const w = String(l);
    if (isActionKey([w, i2, p], "cancel")) {
      n3 && r2.write(cursor.show), process.exit(0);
      return;
    }
    if (!o) return;
    const c3 = i2 === "return" ? 0 : -1, a2 = i2 === "return" ? -1 : 0;
    f$1.moveCursor(r2, c3, a2, () => {
      f$1.clearLine(r2, 1, () => {
        e.once("keypress", t2);
      });
    });
  };
  return n3 && r2.write(cursor.hide), e.once("keypress", t2), () => {
    e.off("keypress", t2), n3 && r2.write(cursor.show), e instanceof ReadStream && e.isTTY && !R && e.setRawMode(false), s.terminal = false, s.close();
  };
}
var getColumns = (e) => "columns" in e && typeof e.columns == "number" ? e.columns : 80;
var getRows = (e) => "rows" in e && typeof e.rows == "number" ? e.rows : 20;
function wrapTextWithPrefix(e, r2, o, n3 = o, s = o, t2) {
  const l = getColumns(e ?? stdout), i2 = dist_default2(o);
  return wrapAnsi(r2, l - i2, {
    hard: true,
    trim: false
  }).split(`
`).map((c3, a2, g) => {
    const m = t2 ? t2(c3, a2) : c3;
    return a2 === 0 ? `${n3}${m}` : a2 === g.length - 1 ? `${s}${m}` : `${o}${m}`;
  }).join(`
`);
}
function runValidation(e, a2) {
  if ("~standard" in e) {
    const n3 = e["~standard"].validate(a2);
    return n3 instanceof Promise ? n3.then((r2) => r2.issues?.at(0)?.message) : n3.issues?.at(0)?.message;
  }
  return e(a2);
}
var C$1 = class C {
  input;
  output;
  _abortSignal;
  rl;
  opts;
  _render;
  _track = false;
  _prevFrame = "";
  _subscribers = /* @__PURE__ */ new Map();
  _cursor = 0;
  state = "initial";
  error = "";
  value;
  userInput = "";
  /**
   * Whether accessible (static, screen-reader friendly) output is enabled for
   * this prompt, resolved from the `accessible` option, the global setting,
   * and the `ACCESSIBLE` env var.
   */
  get accessible() {
    return isAccessible(this.opts.accessible);
  }
  constructor(t2, e = true) {
    const { input: i2 = stdin, output: s = stdout, render: r2, signal: n3, ...o } = t2;
    this.opts = o, this.onKeypress = this.onKeypress.bind(this), this.close = this.close.bind(this), this.render = this.render.bind(this), this._render = r2.bind(this), this._track = e, this._abortSignal = n3, this.input = i2, this.output = s;
  }
  /**
   * Unsubscribe all listeners
   */
  unsubscribe() {
    this._subscribers.clear();
  }
  /**
   * Set a subscriber with opts
   * @param event - The event name
   */
  setSubscriber(t2, e) {
    const i2 = this._subscribers.get(t2) ?? [];
    i2.push(e), this._subscribers.set(t2, i2);
  }
  /**
   * Subscribe to an event
   * @param event - The event name
   * @param cb - The callback
   */
  on(t2, e) {
    this.setSubscriber(t2, { cb: e });
  }
  /**
   * Subscribe to an event once
   * @param event - The event name
   * @param cb - The callback
   */
  once(t2, e) {
    this.setSubscriber(t2, { cb: e, once: true });
  }
  /**
   * Emit an event with data
   * @param event - The event name
   * @param data - The data to pass to the callback
   */
  emit(t2, ...e) {
    const i2 = this._subscribers.get(t2) ?? [], s = [];
    for (const r2 of i2)
      r2.cb(...e), r2.once && s.push(() => i2.splice(i2.indexOf(r2), 1));
    for (const r2 of s)
      r2();
  }
  prompt() {
    return new Promise((t2) => {
      if (this._abortSignal) {
        if (this._abortSignal.aborted)
          return this.state = "cancel", this.close(), t2(CANCEL_SYMBOL);
        this._abortSignal.addEventListener(
          "abort",
          () => {
            this.state = "cancel", this.close();
          },
          { once: true }
        );
      }
      this.rl = f__default.createInterface({
        input: this.input,
        tabSize: 2,
        prompt: "",
        escapeCodeTimeout: 50,
        terminal: true
      }), this.rl.prompt(), this.opts.initialUserInput !== void 0 && this._setUserInput(this.opts.initialUserInput, true), this.input.on("keypress", this.onKeypress), setRawMode(this.input, true), this.output.on("resize", this.render), this.render(), this.once("submit", () => {
        this.output.write(cursor.show), this.output.off("resize", this.render), setRawMode(this.input, false), t2(this.value);
      }), this.once("cancel", () => {
        this.output.write(cursor.show), this.output.off("resize", this.render), setRawMode(this.input, false), t2(CANCEL_SYMBOL);
      });
    });
  }
  _isActionKey(t2, e) {
    return t2 === "	";
  }
  _shouldSubmit(t2, e) {
    return true;
  }
  _setValue(t2) {
    this.value = t2, this.emit("value", this.value);
  }
  _setUserInput(t2, e) {
    this.userInput = t2 ?? "", this.emit("userInput", this.userInput), e && this._track && this.rl && (this.rl.write(this.userInput), this._cursor = this.rl.cursor);
  }
  _clearUserInput() {
    this.rl?.write(null, { ctrl: true, name: "u" }), this._setUserInput("");
  }
  async onKeypress(t2, e) {
    if (this.state !== "validating") {
      if (this._track && e.name !== "return" && (e.name && this._isActionKey(t2, e) && this.rl?.write(null, { ctrl: true, name: "h" }), this._cursor = this.rl?.cursor ?? 0, this._setUserInput(this.rl?.line)), this.state === "error" && (this.state = "active"), e?.name && (!this._track && settings.aliases.has(e.name) && this.emit("cursor", settings.aliases.get(e.name)), settings.actions.has(e.name) && this.emit("cursor", e.name)), t2 && (t2.toLowerCase() === "y" || t2.toLowerCase() === "n") && this.emit("confirm", t2.toLowerCase() === "y"), this.emit("key", t2, e), e?.name === "return" && this._shouldSubmit(t2, e)) {
        if (this.opts.validate) {
          const i2 = runValidation(this.opts.validate, this.value);
          let s;
          i2 instanceof Promise ? (this.state = "validating", this.render(), s = await i2) : s = i2, s && (this.error = s instanceof Error ? s.message : s, this.state = "error", this.rl?.write(this.userInput));
        }
        this.state !== "error" && (this.state = "submit");
      }
      isActionKey([t2, e?.name, e?.sequence], "cancel") && (this.state = "cancel"), (this.state === "submit" || this.state === "cancel") && this.emit("finalize"), this.render(), (this.state === "submit" || this.state === "cancel") && this.close();
    }
  }
  close() {
    this.input.unpipe(), this.input.removeListener("keypress", this.onKeypress), this.output.write(`
`), setRawMode(this.input, false), this.rl?.close(), this.rl = void 0, this.emit(`${this.state}`, this.value), this.unsubscribe();
  }
  restoreCursor() {
    const t2 = wrapAnsi(this._prevFrame, getColumns(this.output), { hard: true, trim: false }).split(`
`).length - 1;
    this.output.write(cursor.move(-999, t2 * -1));
  }
  render() {
    const t2 = wrapAnsi(this._render(this) ?? "", getColumns(this.output), {
      hard: true,
      trim: false
    });
    if (t2 !== this._prevFrame) {
      if (this.state === "initial")
        this.output.write(cursor.hide);
      else {
        const e = diffLines(this._prevFrame, t2), i2 = getRows(this.output);
        if (this.restoreCursor(), e) {
          const s = Math.max(0, e.numLinesAfter - i2), r2 = Math.max(0, e.numLinesBefore - i2);
          let n3 = e.lines.find((o) => o >= s);
          if (n3 === void 0) {
            this._prevFrame = t2;
            return;
          }
          if (e.lines.length === 1) {
            this.output.write(cursor.move(0, n3 - r2)), this.output.write(erase.lines(1));
            const o = t2.split(`
`);
            this.output.write(o[n3]), this._prevFrame = t2, this.output.write(cursor.move(0, o.length - n3 - 1));
            return;
          } else if (e.lines.length > 1) {
            if (s < r2)
              n3 = s;
            else {
              const h2 = n3 - r2;
              h2 > 0 && this.output.write(cursor.move(0, h2));
            }
            this.output.write(erase.down());
            const m = t2.split(`
`).slice(n3);
            this.output.write(m.join(`
`)), this._prevFrame = t2;
            return;
          }
        }
        this.output.write(erase.down());
      }
      this.output.write(t2), this.state === "initial" && (this.state = "active"), this._prevFrame = t2;
    }
  }
};
var r = class extends C$1 {
  get cursor() {
    return this.value ? 0 : 1;
  }
  get _value() {
    return this.cursor === 0;
  }
  constructor(t2) {
    super(t2, false), this.value = !!t2.initialValue, this.on("userInput", () => {
      this.value = this._value;
    }), this.on("confirm", (i2) => {
      this.output.write(cursor.move(0, -1)), this.value = i2, this.state = "submit", this.close();
    }), this.on("cursor", () => {
      this.value = !this.value;
    });
  }
};
var n$1 = class n extends C$1 {
  options;
  cursor = 0;
  get _selectedValue() {
    return this.options[this.cursor];
  }
  changeValue() {
    const e = this._selectedValue;
    this.value = e === void 0 ? void 0 : e.value;
  }
  constructor(e) {
    super(e, false), this.options = e.options;
    const o = this.options.findIndex(({ value: s }) => s === e.initialValue), t2 = o === -1 ? 0 : o;
    this.cursor = this.options[t2]?.disabled ? findCursor(t2, 1, this.options) : t2, this.changeValue(), this.on("cursor", (s) => {
      switch (s) {
        case "left":
        case "up":
          this.cursor = findCursor(this.cursor, -1, this.options);
          break;
        case "down":
        case "right":
          this.cursor = findCursor(this.cursor, 1, this.options);
          break;
      }
      this.changeValue();
    });
  }
};
var n2 = class extends C$1 {
  get userInputWithCursor() {
    if (this.state === "submit")
      return this.userInput;
    const t2 = this.userInput;
    if (this.cursor >= t2.length)
      return `${this.userInput}\u2588`;
    const r2 = t2.slice(0, this.cursor), s = t2.slice(this.cursor, this.cursor + 1), e = t2.slice(this.cursor + 1);
    return `${r2}${styleText("inverse", s)}${e}`;
  }
  get cursor() {
    return this._cursor;
  }
  constructor(t2) {
    super({
      ...t2,
      initialUserInput: t2.initialUserInput ?? t2.initialValue
    }), this.on("userInput", (r2) => {
      this._setValue(r2);
    }), this.on("finalize", () => {
      this.value || (this.value = t2.defaultValue), this.value === void 0 && (this.value = "");
    });
  }
};

// node_modules/.pnpm/@clack+prompts@1.9.0/node_modules/@clack/prompts/dist/index.mjs
import { styleText as styleText2, stripVTControlCharacters } from "node:util";
import process$1 from "node:process";
function isUnicodeSupported() {
  if (process$1.platform !== "win32") {
    return process$1.env.TERM !== "linux";
  }
  return Boolean(process$1.env.CI) || Boolean(process$1.env.WT_SESSION) || Boolean(process$1.env.TERMINUS_SUBLIME) || process$1.env.ConEmuTask === "{cmd::Cmder}" || process$1.env.TERM_PROGRAM === "Terminus-Sublime" || process$1.env.TERM_PROGRAM === "vscode" || process$1.env.TERM === "xterm-256color" || process$1.env.TERM === "alacritty" || process$1.env.TERMINAL_EMULATOR === "JetBrains-JediTerm";
}
var unicode = isUnicodeSupported();
var isCI = () => process.env.CI === "true";
var unicodeOr = (e, o) => unicode ? e : o;
var S_STEP_ACTIVE = unicodeOr("\u25C6", "*");
var S_STEP_CANCEL = unicodeOr("\u25A0", "x");
var S_STEP_ERROR = unicodeOr("\u25B2", "x");
var S_STEP_SUBMIT = unicodeOr("\u25C7", "o");
var S_BAR_START = unicodeOr("\u250C", "T");
var S_BAR = unicodeOr("\u2502", "|");
var S_BAR_END = unicodeOr("\u2514", "\u2014");
var S_BAR_START_RIGHT = unicodeOr("\u2510", "T");
var S_BAR_END_RIGHT = unicodeOr("\u2518", "\u2014");
var S_RADIO_ACTIVE = unicodeOr("\u25CF", ">");
var S_RADIO_INACTIVE = unicodeOr("\u25CB", " ");
var S_CHECKBOX_ACTIVE = unicodeOr("\u25FB", "[\u2022]");
var S_CHECKBOX_SELECTED = unicodeOr("\u25FC", "[+]");
var S_CHECKBOX_INACTIVE = unicodeOr("\u25FB", "[ ]");
var S_PASSWORD_MASK = unicodeOr("\u25AA", "\u2022");
var S_BAR_H = unicodeOr("\u2500", "-");
var S_CORNER_TOP_RIGHT = unicodeOr("\u256E", "+");
var S_CONNECT_LEFT = unicodeOr("\u251C", "+");
var S_CORNER_BOTTOM_RIGHT = unicodeOr("\u256F", "+");
var S_CORNER_BOTTOM_LEFT = unicodeOr("\u2570", "+");
var S_CORNER_TOP_LEFT = unicodeOr("\u256D", "+");
var S_INFO = unicodeOr("\u25CF", "\u2022");
var S_SUCCESS = unicodeOr("\u25C6", "*");
var S_WARN = unicodeOr("\u25B2", "!");
var S_ERROR = unicodeOr("\u25A0", "x");
var symbol = (e) => {
  switch (e) {
    case "initial":
    case "active":
      return styleText2("cyan", S_STEP_ACTIVE);
    case "cancel":
      return styleText2("red", S_STEP_CANCEL);
    case "error":
      return styleText2("yellow", S_STEP_ERROR);
    case "submit":
      return styleText2("green", S_STEP_SUBMIT);
    case "validating":
      return styleText2("dim", S_STEP_ACTIVE);
  }
};
var symbolBar = (e) => {
  switch (e) {
    case "initial":
    case "active":
      return styleText2("cyan", S_BAR);
    case "cancel":
      return styleText2("red", S_BAR);
    case "error":
      return styleText2("yellow", S_BAR);
    case "submit":
      return styleText2("green", S_BAR);
  }
};
function formatInstructionFooter(e, o, r2) {
  const s = r2 ? `${styleText2("cyan", S_BAR)}  ` : "", n3 = wrapTextWithPrefix(e, o.join(" \u2022 "), s).split(`
`);
  return r2 && n3.push(styleText2("cyan", S_BAR_END)), n3;
}
var E$1 = (l, e, w, p, b, C3 = false) => {
  let r2 = e, O = 0;
  if (C3)
    for (let i2 = p - 1; i2 >= w; i2--) {
      const m = l[i2];
      if (m && (r2 -= m.length), O++, r2 <= b) break;
    }
  else
    for (let i2 = w; i2 < p; i2++) {
      const m = l[i2];
      if (m && (r2 -= m.length), O++, r2 <= b) break;
    }
  return { lineCount: r2, removals: O };
};
var limitOptions = ({
  cursor: l,
  options: e,
  style: w,
  output: p = process.stdout,
  maxItems: b = Number.POSITIVE_INFINITY,
  columnPadding: C3 = 0,
  rowPadding: r2 = 4
}) => {
  const i2 = getColumns(p) - C3, m = getRows(p), M = styleText2("dim", "..."), v = Math.max(m - r2, 0), a2 = Math.max(Math.min(b, v), 5);
  let f = 0;
  l >= a2 - 3 && (f = Math.max(
    Math.min(l - a2 + 3, e.length - a2),
    0
  ));
  let d = a2 < e.length && f > 0, c3 = a2 < e.length && f + a2 < e.length;
  const I = Math.min(
    f + a2,
    e.length
  ), s = [];
  let g = 0;
  d && g++, c3 && g++;
  const T = f + (d ? 1 : 0), W2 = I - (c3 ? 1 : 0);
  for (let t2 = T; t2 < W2; t2++) {
    const n3 = e[t2], o = n3 !== void 0 ? w(n3, t2 === l) : "", h2 = wrapAnsi(o, i2, {
      hard: true,
      trim: false
    }).split(`
`);
    s.push(h2), g += h2.length;
  }
  if (g > v) {
    let t2 = 0, n3 = 0, o = g;
    const h2 = l - T;
    let u3 = v;
    const L = () => E$1(s, o, 0, h2, u3), y = () => E$1(
      s,
      o,
      h2 + 1,
      s.length,
      u3,
      true
    );
    d ? ({ lineCount: o, removals: t2 } = L(), o > u3 && (c3 || (u3 -= 1), { lineCount: o, removals: n3 } = y())) : (c3 || (u3 -= 1), { lineCount: o, removals: n3 } = y(), o > u3 && (u3 -= 1, { lineCount: o, removals: t2 } = L())), t2 > 0 && (d = true, s.splice(0, t2)), n3 > 0 && (c3 = true, s.splice(s.length - n3, n3));
  }
  const x = [];
  d && x.push(M);
  for (const t2 of s)
    for (const n3 of t2)
      x.push(n3);
  return c3 && x.push(M), x;
};
var confirm = (e) => {
  const a2 = e.active ?? "Yes", o = e.inactive ?? "No";
  return new r({
    active: a2,
    inactive: o,
    signal: e.signal,
    input: e.input,
    output: e.output,
    initialValue: e.initialValue ?? true,
    render() {
      const i2 = e.withGuide ?? settings.withGuide, u3 = `${symbol(this.state)}  `, l = i2 ? `${styleText2("gray", S_BAR)}  ` : "", f = wrapTextWithPrefix(
        e.output,
        e.message,
        l,
        u3
      ), s = `${i2 ? `${styleText2("gray", S_BAR)}
` : ""}${f}
`, c3 = this.value ? a2 : o;
      switch (this.state) {
        case "submit": {
          const r2 = i2 ? `${styleText2("gray", S_BAR)}  ` : "";
          return `${s}${r2}${styleText2("dim", c3)}`;
        }
        case "cancel": {
          const r2 = i2 ? `${styleText2("gray", S_BAR)}  ` : "";
          return `${s}${r2}${styleText2(["strikethrough", "dim"], c3)}${i2 ? `
${styleText2("gray", S_BAR)}` : ""}`;
        }
        default: {
          const r2 = i2 ? `${styleText2("cyan", S_BAR)}  ` : "", g = i2 ? styleText2("cyan", S_BAR_END) : "";
          return `${s}${r2}${this.value ? `${styleText2("green", S_RADIO_ACTIVE)} ${a2}` : `${styleText2("dim", S_RADIO_INACTIVE)} ${styleText2("dim", a2)}`}${e.vertical ? i2 ? `
${styleText2("cyan", S_BAR)}  ` : `
` : ` ${styleText2("dim", "/")} `}${this.value ? `${styleText2("dim", S_RADIO_INACTIVE)} ${styleText2("dim", o)}` : `${styleText2("green", S_RADIO_ACTIVE)} ${o}`}
${g}
`;
        }
      }
    }
  }).prompt();
};
var MULTISELECT_INSTRUCTIONS = [
  `${styleText2("dim", "\u2191/\u2193")} to navigate`,
  `${styleText2("dim", "Space:")} select`,
  `${styleText2("dim", "Enter:")} confirm`
];
var log = {
  message: (s = [], {
    symbol: e = styleText2("gray", S_BAR),
    secondarySymbol: r2 = styleText2("gray", S_BAR),
    output: m = process.stdout,
    spacing: l = 1,
    withGuide: c3
  } = {}) => {
    const t2 = [], o = c3 ?? settings.withGuide, f = o ? r2 : "", O = o ? `${e}  ` : "", u3 = o ? `${r2}  ` : "";
    for (let i2 = 0; i2 < l; i2++)
      t2.push(f);
    const g = Array.isArray(s) ? s : s.split(`
`);
    if (g.length > 0) {
      const [i2, ...y] = g;
      i2.length > 0 ? t2.push(`${O}${i2}`) : t2.push(o ? e : "");
      for (const p of y)
        p.length > 0 ? t2.push(`${u3}${p}`) : t2.push(o ? r2 : "");
    }
    m.write(`${t2.join(`
`)}
`);
  },
  info: (s, e) => {
    log.message(s, { ...e, symbol: styleText2("blue", S_INFO) });
  },
  success: (s, e) => {
    log.message(s, { ...e, symbol: styleText2("green", S_SUCCESS) });
  },
  step: (s, e) => {
    log.message(s, { ...e, symbol: styleText2("green", S_STEP_SUBMIT) });
  },
  warn: (s, e) => {
    log.message(s, { ...e, symbol: styleText2("yellow", S_WARN) });
  },
  /** alias for `log.warn()`. */
  warning: (s, e) => {
    log.warn(s, e);
  },
  error: (s, e) => {
    log.message(s, { ...e, symbol: styleText2("red", S_ERROR) });
  }
};
var cancel = (o = "", t2) => {
  const i2 = t2?.output ?? process.stdout, e = t2?.withGuide ?? settings.withGuide ? `${styleText2("gray", S_BAR_END)}  ` : "";
  i2.write(`${e}${styleText2("red", o)}

`);
};
var intro = (o = "", t2) => {
  const i2 = t2?.output ?? process.stdout, e = t2?.withGuide ?? settings.withGuide ? `${styleText2("gray", S_BAR_START)}  ` : "";
  i2.write(`${e}${o}
`);
};
var outro = (o = "", t2) => {
  const i2 = t2?.output ?? process.stdout, e = t2?.withGuide ?? settings.withGuide ? `${styleText2("gray", S_BAR)}
${styleText2("gray", S_BAR_END)}  ` : "";
  i2.write(`${e}${o}

`);
};
var W = (o) => o;
var C2 = (o, e, s) => {
  const a2 = {
    hard: true,
    trim: false
  }, i2 = wrapAnsi(o, e, a2).split(`
`), c3 = i2.reduce((n3, t2) => Math.max(dist_default2(t2), n3), 0), u3 = i2.map(s).reduce((n3, t2) => Math.max(dist_default2(t2), n3), 0), g = e - (u3 - c3);
  return wrapAnsi(o, g, a2);
};
var note = (o = "", e = "", s) => {
  const a2 = s?.output ?? process$1.stdout, i2 = s?.withGuide ?? settings.withGuide, c3 = s?.format ?? W, g = ["", ...C2(o, getColumns(a2) - 6, c3).split(`
`).map(c3), ""], n3 = dist_default2(e), t2 = Math.max(
    g.reduce((m, F) => {
      const O = dist_default2(F);
      return O > m ? O : m;
    }, 0),
    n3
  ) + 2, h2 = g.map(
    (m) => `${styleText2("gray", S_BAR)}  ${m}${" ".repeat(t2 - dist_default2(m))}${styleText2("gray", S_BAR)}`
  ).join(`
`), T = i2 ? `${styleText2("gray", S_BAR)}
` : "", l$1 = i2 ? S_CONNECT_LEFT : S_CORNER_BOTTOM_LEFT;
  a2.write(
    `${T}${styleText2("green", S_STEP_SUBMIT)}  ${styleText2("reset", e)} ${styleText2(
      "gray",
      S_BAR_H.repeat(Math.max(t2 - n3 - 1, 1)) + S_CORNER_TOP_RIGHT
    )}
${h2}
${styleText2("gray", l$1 + S_BAR_H.repeat(t2 + 2) + S_CORNER_BOTTOM_RIGHT)}
`
  );
};
var Y = 3e4;
var Z = (c3) => styleText2("magenta", c3);
var spinner = ({
  indicator: c3 = "dots",
  onCancel: b,
  output: n3 = process.stdout,
  cancelMessage: _,
  errorMessage: C3,
  frames: M = unicode ? ["\u25D2", "\u25D0", "\u25D3", "\u25D1"] : ["\u2022", "o", "O", "0"],
  delay: O = unicode ? 80 : 120,
  signal: g,
  ...E
} = {}) => {
  const u3 = isCI(), h2 = isAccessible(E.accessible);
  let x, I, p = false, l = false, r2 = "", v, w = performance.now();
  const y = getColumns(n3), F = E?.styleFrame ?? Z, S = (e) => {
    const s = e > 1 ? C3 ?? settings.messages.error : _ ?? settings.messages.cancel;
    l = e === 1, p && (m(s, e), l && typeof b == "function" && b());
  }, $ = () => S(2), a2 = () => S(1), H = () => {
    process.on("uncaughtExceptionMonitor", $), process.on("unhandledRejection", $), process.on("SIGINT", a2), process.on("SIGTERM", a2), process.on("exit", S), g && g.addEventListener("abort", a2);
  }, B = () => {
    process.removeListener("uncaughtExceptionMonitor", $), process.removeListener("unhandledRejection", $), process.removeListener("SIGINT", a2), process.removeListener("SIGTERM", a2), process.removeListener("exit", S), g && g.removeEventListener("abort", a2);
  }, R2 = () => {
    if (v === void 0) return;
    u3 && n3.write(`
`);
    const s = wrapAnsi(v, y, {
      hard: true,
      trim: false
    }).split(`
`);
    s.length > 1 && n3.write(cursor.up(s.length - 1)), n3.write(cursor.to(0)), n3.write(erase.down());
  }, L = (e) => e.replace(/\.+$/, ""), T = (e) => {
    const s = (performance.now() - e) / 1e3, i2 = Math.floor(s / 60), t2 = Math.floor(s % 60);
    return i2 > 0 ? `[${i2}m ${t2}s]` : `[${t2}s]`;
  }, N = E.withGuide ?? settings.withGuide, P = (e = "") => {
    if (p = true, l = false, r2 = L(e), w = performance.now(), H(), h2) {
      r2 !== "" && n3.write(`${r2}
`), I = setInterval(() => {
        n3.write(r2 === "" ? `still working
` : `still working: ${r2}
`);
      }, Y);
      return;
    }
    x = block({ output: n3 }), N && n3.write(`${styleText2("gray", S_BAR)}
`);
    let s = 0, i2 = 0;
    I = setInterval(() => {
      if (u3 && r2 === v)
        return;
      R2(), v = r2;
      const t2 = F(M[s]);
      let o;
      if (u3)
        o = `${t2}  ${r2}...`;
      else if (c3 === "timer")
        o = `${t2}  ${r2} ${T(w)}`;
      else {
        const j = ".".repeat(Math.floor(i2)).slice(0, 3);
        o = `${t2}  ${r2}${j}`;
      }
      const D = wrapAnsi(o, y, {
        hard: true,
        trim: false
      });
      n3.write(D), s = s + 1 < M.length ? s + 1 : 0, i2 = i2 < 4 ? i2 + 0.125 : 0;
    }, O);
  }, m = (e = "", s = 0, i2 = false) => {
    if (p) {
      if (p = false, l = s === 1, clearInterval(I), h2 || R2(), r2 = e ?? r2, !i2)
        if (h2) {
          const t2 = s === 1 ? _ ?? settings.messages.cancel : s === 2 ? C3 ?? settings.messages.error : "Done", o = r2 || t2;
          c3 === "timer" ? n3.write(`${o} ${T(w)}
`) : n3.write(`${o}
`);
        } else {
          const t2 = s === 0 ? styleText2("green", S_STEP_SUBMIT) : s === 1 ? styleText2("red", S_STEP_CANCEL) : styleText2("red", S_STEP_ERROR);
          c3 === "timer" ? n3.write(`${t2}  ${r2} ${T(w)}
`) : n3.write(`${t2}  ${r2}
`);
        }
      B(), x?.();
    }
  };
  return {
    start: P,
    stop: (e = "") => m(e, 0),
    message: (e = "") => {
      r2 = L(e ?? r2);
    },
    cancel: (e = "") => m(e, 1),
    error: (e = "") => m(e, 2),
    clear: () => m("", 0, true),
    get isCancelled() {
      return l;
    }
  };
};
var u2 = {
  light: unicodeOr("\u2500", "-"),
  heavy: unicodeOr("\u2501", "="),
  block: unicodeOr("\u2588", "#")
};
var SELECT_INSTRUCTIONS = [
  `${styleText2("dim", "\u2191/\u2193")} to navigate`,
  `${styleText2("dim", "Enter:")} confirm`
];
var c2 = (t2, o) => t2.includes(`
`) ? t2.split(`
`).map((d) => o(d)).join(`
`) : o(t2);
var select = (t2) => {
  const o = (n3, m) => {
    if (n3 === void 0)
      return "";
    const s = n3.label ?? String(n3.value);
    switch (m) {
      case "disabled":
        return `${styleText2("gray", S_RADIO_INACTIVE)} ${c2(s, (i2) => styleText2("gray", i2))}${n3.hint ? ` ${styleText2("dim", `(${n3.hint ?? "disabled"})`)}` : ""}`;
      case "selected":
        return `${c2(s, (i2) => styleText2("dim", i2))}`;
      case "active":
        return `${styleText2("green", S_RADIO_ACTIVE)} ${s}${n3.hint ? ` ${styleText2("dim", `(${n3.hint})`)}` : ""}`;
      case "cancelled":
        return `${c2(s, (i2) => styleText2(["strikethrough", "dim"], i2))}`;
      default:
        return `${styleText2("dim", S_RADIO_INACTIVE)} ${c2(s, (i2) => styleText2("dim", i2))}`;
    }
  }, d = t2.showInstructions ?? true;
  return new n$1({
    options: t2.options,
    signal: t2.signal,
    input: t2.input,
    output: t2.output,
    initialValue: t2.initialValue,
    render() {
      const n3 = t2.withGuide ?? settings.withGuide, m = `${symbol(this.state)}  `, s = `${symbolBar(this.state)}  `, i2 = wrapTextWithPrefix(
        t2.output,
        t2.message,
        s,
        m
      ), u3 = `${n3 ? `${styleText2("gray", S_BAR)}
` : ""}${i2}
`;
      switch (this.state) {
        case "submit": {
          const r2 = n3 ? `${styleText2("gray", S_BAR)}  ` : "", a2 = wrapTextWithPrefix(
            t2.output,
            o(this.options[this.cursor], "selected"),
            r2
          );
          return `${u3}${a2}`;
        }
        case "cancel": {
          const r2 = n3 ? `${styleText2("gray", S_BAR)}  ` : "", a2 = wrapTextWithPrefix(
            t2.output,
            o(this.options[this.cursor], "cancelled"),
            r2
          );
          return `${u3}${a2}${n3 ? `
${styleText2("gray", S_BAR)}` : ""}`;
        }
        default: {
          const r2 = n3 ? `${styleText2("cyan", S_BAR)}  ` : "", a2 = u3.split(`
`).length, p = d ? formatInstructionFooter(t2.output, SELECT_INSTRUCTIONS, n3) : n3 ? [styleText2("cyan", S_BAR_END)] : [], f = p.join(`
`), b = p.length + 1;
          return `${u3}${r2}${limitOptions({
            output: t2.output,
            cursor: this.cursor,
            options: this.options,
            maxItems: t2.maxItems,
            columnPadding: r2.length,
            rowPadding: a2 + b,
            style: (g, x) => o(g, g.disabled ? "disabled" : x ? "active" : "inactive")
          }).join(`
${r2}`)}
${f}
`;
        }
      }
    }
  }).prompt();
};
var i = `${styleText2("gray", S_BAR)}  `;
var text = (t2) => new n2({
  validate: t2.validate,
  placeholder: t2.placeholder,
  defaultValue: t2.defaultValue,
  initialValue: t2.initialValue,
  output: t2.output,
  signal: t2.signal,
  input: t2.input,
  render() {
    const r2 = t2?.withGuide ?? settings.withGuide, l = `${`${r2 ? `${styleText2("gray", S_BAR)}
` : ""}${symbol(this.state)}  `}${t2.message}
`, d = t2.placeholder && t2.placeholder.length > 0 ? (
      // biome-ignore lint/style/noNonNullAssertion: guarded by placeholder.length > 0
      styleText2("inverse", t2.placeholder[0]) + styleText2("dim", t2.placeholder.slice(1))
    ) : styleText2(["inverse", "hidden"], "_"), o = this.userInput ? this.userInputWithCursor : d, s = this.value ?? "";
    switch (this.state) {
      case "validating": {
        const n3 = r2 ? `${styleText2("cyan", S_BAR)}  ` : "", i2 = r2 ? styleText2("cyan", S_BAR_END) : "", c3 = styleText2("dim", o), $ = styleText2("dim", "Validating...");
        return `${l}${n3}${c3}
${i2}  ${$}
`;
      }
      case "error": {
        const n3 = this.error ? `  ${styleText2("yellow", this.error)}` : "", i2 = r2 ? `${styleText2("yellow", S_BAR)}  ` : "", c3 = r2 ? styleText2("yellow", S_BAR_END) : "";
        return `${l.trim()}
${i2}${o}
${c3}${n3}
`;
      }
      case "submit": {
        const n3 = s ? `${r2 ? "  " : ""}${styleText2("dim", s)}` : "", i2 = r2 ? styleText2("gray", S_BAR) : "";
        return `${l}${i2}${n3}`;
      }
      case "cancel": {
        const n3 = s ? `  ${styleText2(["strikethrough", "dim"], s)}` : "", i2 = r2 ? styleText2("gray", S_BAR) : "";
        return `${l}${i2}${n3}${s.trim() ? `
${i2}` : ""}`;
      }
      default: {
        const n3 = r2 ? `${styleText2("cyan", S_BAR)}  ` : "", i2 = r2 ? styleText2("cyan", S_BAR_END) : "";
        return `${l}${n3}${o}
${i2}
`;
      }
    }
  }
}).prompt();

// bin/reporter.ts
var TAG_WIDTH = 7;
var CANCEL_EXIT_CODE = 130;
var FIRST_FRAME_MS = 90;
function isInteractive({ stream = process.stdout, env = process.env } = {}) {
  return Boolean(stream.isTTY && !env.CI && !env.NO_COLOR);
}
function tagPrefix(tag) {
  return tag === void 0 ? "" : `${styleText3("cyan", tag.padStart(TAG_WIDTH))}  `;
}
function plainReporter(stream, errorStream) {
  return {
    interactive: false,
    intro() {
    },
    async step(_label, run, _options) {
      return run();
    },
    summary(_headline, _details) {
    },
    log(line) {
      stream.write(`${line}
`);
    },
    warn(line) {
      stream.write(`${line}
`);
    },
    error(line) {
      errorStream.write(`${line}
`);
    },
    outro(next) {
      if (next !== void 0) stream.write(`${next}
`);
    }
  };
}
function interactiveReporter(stream, errorStream) {
  const closingBox = (lines) => note(lines.join("\n"), void 0, { output: stream });
  return {
    interactive: true,
    intro(version, folder) {
      const badge = styleText3(["bold", "inverse"], version === void 0 ? " agent-factory " : ` agent-factory ${version} `);
      const where = folder === void 0 ? "" : `  ${styleText3("dim", folder)}`;
      intro(`${badge}${where}`, { output: stream });
    },
    summary(headline, details = [], { tag } = {}) {
      const lines = [`${tagPrefix(tag)}${headline}`, ...details.map((detail) => styleText3("dim", detail))];
      log.message(lines.join("\n"), { output: stream });
    },
    async step(label, run, { tag } = {}) {
      const indicator = spinner({ output: stream });
      const onCancelExit = (code) => {
        if (code === 0) process.exitCode = CANCEL_EXIT_CODE;
      };
      const prefix = tagPrefix(tag);
      const started = Date.now();
      process.on("exit", onCancelExit);
      indicator.start(label);
      try {
        await new Promise((resolve2) => setTimeout(resolve2, FIRST_FRAME_MS));
        const result = await run();
        indicator.stop(`${prefix}\u2714 ${label} ${styleText3("dim", `[${Date.now() - started}ms]`)}`);
        return result;
      } catch (error) {
        indicator.clear();
        throw error;
      } finally {
        process.removeListener("exit", onCancelExit);
      }
    },
    log(line, { tag } = {}) {
      log.message(`${tagPrefix(tag)}${line}`, { output: stream });
    },
    warn(line) {
      log.warn(line, { output: stream });
    },
    error(line) {
      const [first, ...fix] = line.split("\n");
      const lines = [`${styleText3("red", "\u2716")} ${first}`, ...fix.map((detail) => styleText3("dim", detail))];
      errorStream.write(`${lines.join("\n")}
`);
    },
    outro(next, details = []) {
      if (details.length === 0) return outro(next ?? "Done", { output: stream });
      closingBox(next === void 0 ? details : [...details, next]);
      outro("Done", { output: stream });
    }
  };
}
function createReporter({ stream = process.stdout, errorStream = process.stderr, env = process.env } = {}) {
  return isInteractive({ stream, env }) ? interactiveReporter(stream, errorStream) : plainReporter(stream, errorStream);
}

// bin/summary.ts
var FORGE_NAMES = { github: "GitHub", gitlab: "GitLab" };
function summarizeChanges(changes) {
  const count = (verb) => changes.filter((change) => change.startsWith(`${verb} `)).length;
  return { total: changes.length, renamed: count("renamed"), removed: count("removed"), added: count("added"), updated: count("updated") };
}
function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
function formatDuration(ms) {
  return `${(ms / 1e3).toFixed(1)}s`;
}
function builtLine(manifest) {
  return `agent-factory build -> ${manifest.files.length} files written`;
}
function closingDetails(manifest, started, now) {
  return [`${plural(manifest.files.length, "file")} written in ${formatDuration(now - started)}`];
}
function detectedLine({ binding }) {
  const forge = String(binding.ci?.forge ?? "");
  const values = [binding.toolchain?.package_manager, FORGE_NAMES[forge] ?? forge, binding.ci?.base_branch];
  return values.filter((value) => value !== void 0 && value !== "").join(" \xB7 ");
}
function updateNextStep(changes) {
  const toDecide = changes.filter((change) => change.includes(" \u2014 to decide: ")).length;
  return toDecide === 0 ? "Next: review the diff and commit harness/, .agent-factory/ and the generated files" : `Next: decide the ${plural(toDecide, "change")} marked \xABto decide\xBB in harness/project.yaml, then commit`;
}

// bin/generate.ts
function generate(projectRoot) {
  const unresolved = checkBindingPlaceholders(projectRoot, loadProjectBinding(projectRoot));
  if (unresolved.length > 0) throw new Error(unresolved.join("\n"));
  const manifest = buildManifest(projectRoot);
  writeManifest(projectRoot, manifest);
  return manifest;
}
function verify(projectRoot) {
  const errors = [];
  const lines = [];
  const ok = runChecks(projectRoot, { log: (line) => lines.push(line), error: (line) => errors.push(line) });
  return { ok, lines, errors };
}
function reportVerification({ ok, lines, errors }, reporter) {
  for (const line of lines) reporter.log(line);
  if (!ok) throw new Error(errors.join("\n"));
}
function build({ projectRoot, reporter = createReporter() }) {
  reporter.log(builtLine(generate(projectRoot)));
}
function check({ projectRoot, reporter = createReporter() }) {
  reportVerification(verify(projectRoot), reporter);
}
async function buildStep(projectRoot, reporter) {
  const manifest = await reporter.step("Generating the files", async () => generate(projectRoot), { tag: "build" });
  reporter.log(builtLine(manifest));
  return manifest;
}
async function checkStep(projectRoot, reporter) {
  let result;
  try {
    await reporter.step(
      "Checking the installation",
      async () => {
        result = verify(projectRoot);
        if (!result.ok) throw new Error(result.errors.join("\n"));
      },
      { tag: "build" }
    );
  } catch (error) {
    if (result === void 0) throw error;
  }
  if (result !== void 0) reportVerification(result, reporter);
}

// bin/init.ts
import { cpSync as cpSync3, existsSync as existsSync6, rmSync as rmSync3 } from "node:fs";
import path14 from "node:path";

// bin/harness-cleanup.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import path6 from "node:path";

// scripts/context/ctx-git.mjs
import { spawnSync } from "node:child_process";

// scripts/diff-size.mjs
var COMMAND_MAX_BUFFER = 256 * 1024 * 1024;

// scripts/context/ctx-git.mjs
function gitGrep(root, args) {
  const result = spawnSync("git", ["grep", ...args], { cwd: root, encoding: "utf8", maxBuffer: COMMAND_MAX_BUFFER });
  if (result.status === 0) return result.stdout;
  if (result.status === 1) return "";
  throw new Error(`git grep failed: ${(result.stderr ?? "").trim()}`);
}

// bin/harness-scripts.ts
var import_yaml3 = __toESM(require_dist(), 1);
import path5 from "node:path";
var CORE_SCRIPTS = /* @__PURE__ */ new Set(["build", "check", "ctx", "run-metrics", "watch-run", "review-consolidate", "otel-receiver", "diff-size", "run-state"]);
var BUNDLED_DIR = ".agent-factory/bin/";
var UPDATE_COMMAND = "npx --yes github:alex129/agent-factory update";
var STEP_COMMAND = /^(?:pnpm|npm|yarn|bun)(?: run)? (harness:\S+)$/;
function normalize(file) {
  return file.replace(/^\.\//, "");
}
function bundledName(token) {
  return token.endsWith(".mjs") && CORE_SCRIPTS.has(path5.posix.basename(token, ".mjs")) ? path5.posix.basename(token, ".mjs") : void 0;
}
function classify(command) {
  const tokens = command.trim().split(/\s+/);
  const runsBundled = tokens.some((token) => bundledName(token) !== void 0);
  const runsTests = tokens.includes("--test") || tokens.some((token) => /\.(test|spec)\./.test(token));
  if (runsTests && !runsBundled) return { kind: "remove" };
  const match = command.match(/^node\s+(\S+)((?:\s[\s\S]*)?)$/);
  const [, script = "", rest = ""] = match ?? [];
  if (match !== null && !normalize(script).startsWith(BUNDLED_DIR)) {
    const name = bundledName(script);
    if (name !== void 0) return { kind: "rewrite", command: `node ${BUNDLED_DIR}${name}.mjs${rest}` };
  }
  return { kind: "keep" };
}
function addUpdateScript(scripts) {
  const hasHarnessScript = scripts["harness:build"] !== void 0 || scripts["harness:check"] !== void 0;
  if (!hasHarnessScript || scripts["harness:update"] !== void 0) return false;
  scripts["harness:update"] = UPDATE_COMMAND;
  return true;
}
function editHarnessScripts(scripts) {
  const removed = [];
  const replaced = [];
  const done = [];
  for (const [name, command] of Object.entries({ ...scripts })) {
    if (!name.startsWith("harness:")) continue;
    const action = classify(command);
    if (action.kind === "keep") continue;
    replaced.push(command);
    if (action.kind === "remove") {
      delete scripts[name];
      removed.push(name);
      done.push(`package.json: removed ${name}`);
    } else {
      scripts[name] = action.command;
      done.push(`package.json: rewrote ${name}`);
    }
  }
  const added = addUpdateScript(scripts);
  if (added) done.push("package.json: added harness:update");
  return { removed, replaced, done, changed: replaced.length > 0 || added };
}
function pathTokens(command) {
  return command.split(/\s+/).map((token) => token.replace(/^['"]|['"]$/g, "")).filter((token) => token !== "node" && !token.startsWith("-") && /[./]/.test(token) && !normalize(token).startsWith(BUNDLED_DIR));
}
function globPattern(name) {
  return new RegExp(`^${name.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
}
function removableSteps(text2, removed) {
  const ranges = [];
  (0, import_yaml3.visit)((0, import_yaml3.parseDocument)(text2), {
    Seq(_key, seq) {
      for (const item of seq.items) {
        if (!(0, import_yaml3.isMap)(item) || !item.range) continue;
        const command = item.get("run");
        const match = typeof command === "string" ? command.trim().match(STEP_COMMAND) : null;
        if (match?.[1] !== void 0 && removed.includes(match[1])) ranges.push({ start: item.range[0], end: item.range[2], command: match[0] });
      }
    }
  });
  return ranges;
}
function withoutSteps(source, removed) {
  let text2 = source;
  const commands = [];
  for (const { start, end, command } of removableSteps(source, removed).sort((a2, b) => b.start - a2.start)) {
    const lineStart = text2.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = text2[end - 1] !== "\n" && text2[end] === "\n" ? end + 1 : end;
    text2 = text2.slice(0, lineStart) + text2.slice(lineEnd);
    commands.push(command);
  }
  return { text: text2, commands };
}
function ownedScriptNotes(scripts, directories) {
  return Object.entries(scripts).flatMap(([name, command]) => {
    if (!name.startsWith("harness:") || command.includes(BUNDLED_DIR)) return [];
    const directory = directories.find((candidate) => command.includes(`${candidate}/`));
    if (directory === void 0) return [];
    return [`package.json: ${name} names ${directory}/ \u2014 to decide: replace it with a bundled script or delete the directory`];
  });
}
function removedScriptNotes(name, hits) {
  const matcher = new RegExp(`${name}(?![\\w:-])`);
  return hits.filter((hit) => matcher.test(hit)).map((hit) => {
    const [file, line] = hit.split(":");
    return `${file}:${line} runs ${name}, which was removed \u2014 to decide: remove it or replace it with the bundled equivalent`;
  });
}
function recordText(done, toDecide) {
  const section = (lines) => lines.length === 0 ? "None" : lines.map((line) => `- ${line}`).join("\n");
  return `## Done

${section(done)}

## To decide

${section(toDecide)}
`;
}

// bin/harness-cleanup.ts
var RECORD_FILE = ".agent-factory/previous/harness-cleanup.md";
function isGitRepository(projectRoot) {
  return spawnSync2("git", ["rev-parse", "--is-inside-work-tree"], { cwd: projectRoot, encoding: "utf8" }).status === 0;
}
function expandPath(projectRoot, token) {
  const relative = normalize(token);
  if (!relative.includes("*")) return existsSync(path6.join(projectRoot, relative)) ? [relative] : [];
  const directory = path6.posix.dirname(relative);
  const pattern = globPattern(path6.posix.basename(relative));
  const absolute = path6.join(projectRoot, directory);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute, { withFileTypes: true }).filter((entry) => entry.isFile() && pattern.test(entry.name)).map((entry) => path6.posix.join(directory, entry.name));
}
function readManifest(projectRoot) {
  const file = path6.join(projectRoot, "package.json");
  if (!existsSync(file)) return void 0;
  const text2 = readFileSync(file, "utf8");
  const indent = text2.match(/^\{\r?\n([ \t]+)"/)?.[1] ?? "	";
  const manifest = JSON.parse(text2);
  return { file, manifest, indent, trailingNewline: text2.endsWith("\n") };
}
function editManifest(projectRoot, done) {
  const loaded = readManifest(projectRoot);
  const scripts = loaded?.manifest.scripts;
  if (loaded === void 0 || scripts === void 0) return { removed: [], files: [], remaining: {} };
  const edit = editHarnessScripts(scripts);
  const files = edit.replaced.flatMap((command) => pathTokens(command).flatMap((token) => expandPath(projectRoot, token)));
  done.push(...edit.done);
  if (edit.changed) {
    writeFileSync(loaded.file, JSON.stringify(loaded.manifest, null, loaded.indent) + (loaded.trailingNewline ? "\n" : ""));
  }
  return { removed: edit.removed, files, remaining: scripts };
}
function editWorkflows(projectRoot, removed, done) {
  const directory = path6.join(projectRoot, ".github", "workflows");
  if (removed.length === 0 || !existsSync(directory)) return;
  for (const name of readdirSync(directory).filter((file) => /\.ya?ml$/.test(file))) {
    const file = path6.join(directory, name);
    const { text: text2, commands } = withoutSteps(readFileSync(file, "utf8"), removed);
    for (const command of commands) done.push(`.github/workflows/${name}: removed step ${command}`);
    if (commands.length > 0) writeFileSync(file, text2);
  }
}
function referencesTo(projectRoot, pattern, flags) {
  return gitGrep(projectRoot, [...flags, "--untracked", "--exclude-standard", "-F", pattern, "--", ":!.agent-factory"]).split("\n").filter(Boolean);
}
function keptReason(projectRoot, file, candidates) {
  try {
    const referrers = referencesTo(projectRoot, file, ["-l"]).filter((other) => !candidates.includes(other));
    if (referrers.length === 0) return void 0;
    return `still referenced by ${referrers.join(", ")}, update the references and delete it`;
  } catch (error) {
    return `reference check failed (${error.message}), delete it when nothing references it`;
  }
}
function removeEmptyDirectories(projectRoot, file) {
  let directory = path6.dirname(file);
  while (directory !== "." && existsSync(path6.join(projectRoot, directory)) && readdirSync(path6.join(projectRoot, directory)).length === 0) {
    rmdirSync(path6.join(projectRoot, directory));
    directory = path6.dirname(directory);
  }
}
function deleteFiles(projectRoot, candidates, { done, toDecide }) {
  const inRepository = isGitRepository(projectRoot);
  const unique = [...new Set(candidates)];
  const deleted = [];
  for (const file of unique) {
    const reason = inRepository ? keptReason(projectRoot, file, unique) : "not deleted outside a git repository, delete it when nothing references it";
    if (reason !== void 0) {
      toDecide.push(`${file} \u2014 to decide: ${reason}`);
      continue;
    }
    rmSync(path6.join(projectRoot, file), { force: true });
    deleted.push(file);
    done.push(`deleted ${file}`);
  }
  for (const file of deleted) removeEmptyDirectories(projectRoot, file);
}
function listReferences(projectRoot, removed, toDecide) {
  for (const name of removed) {
    try {
      toDecide.push(...removedScriptNotes(name, referencesTo(projectRoot, name, ["-n"])));
    } catch (error) {
      toDecide.push(`${name} \u2014 to decide: reference check failed (${error.message}), search the project for the removed script`);
    }
  }
}
function writeRecord(projectRoot, { done, toDecide }) {
  const file = path6.join(projectRoot, RECORD_FILE);
  if (done.length === 0 && toDecide.length === 0 && existsSync(file)) return;
  mkdirSync(path6.dirname(file), { recursive: true });
  writeFileSync(file, recordText(done, toDecide));
}
function cleanupOldHarness({ projectRoot }) {
  const notes = { done: [], toDecide: [] };
  const edit = editManifest(projectRoot, notes.done);
  editWorkflows(projectRoot, edit.removed, notes.done);
  const directories = [...new Set(edit.files.map((file) => path6.posix.dirname(file)).filter((directory) => directory !== "."))];
  deleteFiles(projectRoot, edit.files, notes);
  notes.toDecide.push(...ownedScriptNotes(edit.remaining, directories));
  if (isGitRepository(projectRoot)) listReferences(projectRoot, edit.removed, notes.toDecide);
  writeRecord(projectRoot, notes);
  return notes;
}

// bin/init-answers.ts
import { readFileSync as readFileSync3, writeFileSync as writeFileSync2 } from "node:fs";
import path8 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
var import_yaml5 = __toESM(require_dist(), 1);

// bin/init-values.ts
var import_yaml4 = __toESM(require_dist(), 1);

// bin/project-values.ts
var EXEC_PREFIXES = { pnpm: "pnpm exec", npm: "npx", yarn: "yarn", bun: "bunx" };
var FILES = "<file> <file> \u2026";
function slugify(text2) {
  return text2.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function deriveTelemetry(productName) {
  const slug = slugify(productName);
  return { receiver_id: `${slug}-otel-receiver`, events_log: `~/.cache/${slug}/otel-events.jsonl` };
}
function formatterFor(configs, manager) {
  if (configs.length === 0) return {};
  const has = (pattern) => configs.some((name) => pattern.test(name));
  const exec2 = EXEC_PREFIXES[manager ?? "npm"] ?? EXEC_PREFIXES.npm;
  if (has(/^biome\.jsonc?$/)) {
    return {
      pre_commit_format: `${exec2} biome format --write`,
      format_files: `${exec2} biome check --write --files-ignore-unknown=true --no-errors-on-unmatched ${FILES}`,
      lint_files: `${exec2} biome lint ${FILES}`,
      lint_config: configs
    };
  }
  const eslint = has(/^eslint\.config\./) || has(/^\.eslintrc/);
  const prettier = has(/^\.prettierrc/) || has(/^prettier\.config\./);
  const formatter = { lint_config: configs };
  if (prettier) formatter.pre_commit_format = `${exec2} prettier --write`;
  if (prettier) formatter.format_files = `${exec2} prettier --write ${FILES}`;
  else if (eslint) formatter.format_files = `${exec2} eslint --fix ${FILES}`;
  if (eslint) formatter.lint_files = `${exec2} eslint ${FILES}`;
  else if (prettier) formatter.lint_files = `${exec2} prettier --check ${FILES}`;
  return formatter;
}

// bin/init-values.ts
var TRACKERS = {
  linear: { name: "Linear", connector: "linear" },
  github: { name: "GitHub Issues", connector: "github" },
  jira: { name: "Jira", connector: "jira" }
};
var OPERATIONS = ["read", "children", "find", "set_state", "create"];
var FILE_TRACKER = {
  name: "Task files",
  connector: "none",
  team: "none",
  read: "reading the file tasks/<ID>.md of the repository (its title, description and acceptance criteria), with no tracker call",
  children: "listing the files under tasks/ whose front matter names the issue as parent, with no tracker call",
  find: "listing the files under tasks/ and matching their title line, with no tracker call",
  set_state: "writing the state line of the file tasks/<ID>.md, with no tracker call",
  create: "writing a new file tasks/<ID>.md with its title and description, with no tracker call"
};
var DEFAULT_LANGUAGE = "en";
var DEFAULT_LANGUAGE_NAME = "English";
var DEFAULT_TRACKER = "none";
var TRACKER_CHOICES = [DEFAULT_TRACKER, ...Object.keys(TRACKERS)];
function defaultInitAnswers() {
  return { language: DEFAULT_LANGUAGE, languageName: DEFAULT_LANGUAGE_NAME, tracker: DEFAULT_TRACKER };
}
function languageNameOf(code) {
  try {
    return new Intl.DisplayNames([DEFAULT_LANGUAGE], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
function currentValue(doc, keys) {
  const node = doc.getIn(keys);
  return (0, import_yaml4.isNode)(node) ? node.toJSON() : node;
}
function setValue(doc, keys, value) {
  if (value === void 0 || value === "") return;
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) setValue(doc, [...keys, key], child);
    return;
  }
  if (JSON.stringify(currentValue(doc, keys)) === JSON.stringify(value)) return;
  doc.setIn(keys, value);
}
function trackerValues(answers, current) {
  if (answers.tracker === void 0) return {};
  const isFiles = answers.tracker === DEFAULT_TRACKER;
  const { issuePrefix = current.issue_prefix } = answers;
  const identity = isFiles ? FILE_TRACKER : TRACKERS[answers.tracker];
  const operations = Object.fromEntries(
    OPERATIONS.map((operation) => [operation, isFiles ? FILE_TRACKER[operation] : `${operation} with the ${identity?.name} connector`])
  );
  return {
    name: identity?.name,
    connector: identity?.connector,
    team: isFiles ? FILE_TRACKER.team : answers.team,
    issue_prefix: issuePrefix,
    branch_prefix: issuePrefix?.toLowerCase(),
    ...operations
  };
}
function setInitValues(doc, { detected, answers, hasTestScript }) {
  setValue(doc, [], detected.binding);
  const manager = detected.binding.toolchain?.package_manager;
  if (manager !== void 0 && hasTestScript) setValue(doc, ["tests", "unit", "run_file"], `${manager} run test -- <file>`);
  setValue(doc, ["product"], { name: answers.name, description: answers.description });
  setValue(doc, ["product", "agents_title"], answers.name);
  if (answers.name) setValue(doc, ["telemetry"], deriveTelemetry(answers.name));
  setValue(doc, ["reports"], { language: answers.language, language_name: answers.languageName });
  const currentTracker = currentValue(doc, ["tracker"]) ?? {};
  setValue(doc, ["tracker"], trackerValues(answers, currentTracker));
  setValue(doc, ["ci", "base_branch"], answers.baseBranch);
}

// bin/project-detection.ts
import { spawnSync as spawnSync3 } from "node:child_process";
import { existsSync as existsSync2, readdirSync as readdirSync2, readFileSync as readFileSync2 } from "node:fs";
import path7 from "node:path";
var LOCKFILES = [
  ["pnpm-lock.yaml", "pnpm"],
  ["package-lock.json", "npm"],
  ["yarn.lock", "yarn"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"]
];
var INSTALL_COMMANDS = {
  pnpm: "pnpm install --frozen-lockfile",
  npm: "npm ci",
  yarn: "yarn install --frozen-lockfile",
  bun: "bun install --frozen-lockfile"
};
var BASE_BRANCHES = ["main", "master", "develop", "trunk"];
var ORIGIN_PREFIX = "refs/remotes/origin/";
var GITHUB = { forge: "GitHub", forge_cli: "gh", forge_url: "https://github.com" };
var LINT_CONFIG_FILES = [/^biome\.jsonc?$/, /^eslint\.config\./, /^\.eslintrc/, /^\.prettierrc/, /^prettier\.config\./];
var MIGRATION_FOLDERS = [
  ["prisma/migrations", "prisma"],
  ["drizzle", "drizzle"]
];
function readJson(file) {
  try {
    return JSON.parse(readFileSync2(file, "utf8"));
  } catch {
    return void 0;
  }
}
function detectLintConfig(projectRoot) {
  return readdirSync2(projectRoot).filter((name) => LINT_CONFIG_FILES.some((pattern) => pattern.test(name)));
}
function detectMigrations(projectRoot) {
  const found = MIGRATION_FOLDERS.find(([folder]) => existsSync2(path7.join(projectRoot, folder)));
  return found === void 0 ? void 0 : { tool: found[1], folder: `${found[0]}/` };
}
function detectGit(projectRoot, run) {
  const git = (...args) => {
    const result = run("git", args, { cwd: projectRoot, encoding: "utf8" });
    return result.status === 0 ? String(result.stdout).trim() : void 0;
  };
  const remote = git("remote", "get-url", "origin");
  const originHead = git("symbolic-ref", "refs/remotes/origin/HEAD");
  const branches = (git("for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin") ?? "").split("\n").map((ref) => ref.replace(/^refs\/heads\//, "").replace(ORIGIN_PREFIX, "")).filter((branch) => BASE_BRANCHES.includes(branch));
  const resolved = originHead?.startsWith(ORIGIN_PREFIX) ? originHead.slice(ORIGIN_PREFIX.length) : void 0;
  return { remote, resolved, candidates: resolved === void 0 ? [...new Set(branches)] : [resolved] };
}
function detectProject(projectRoot, { run = spawnSync3 } = {}) {
  const binding = {};
  const put = (section, key, value) => {
    if (value === void 0) return;
    binding[section] = { ...binding[section], [key]: value };
  };
  const manager = LOCKFILES.find(([file]) => existsSync2(path7.join(projectRoot, file)))?.[1];
  put("toolchain", "package_manager", manager);
  const { remote, resolved, candidates } = detectGit(projectRoot, run);
  const githubWorkflows = existsSync2(path7.join(projectRoot, ".github", "workflows"));
  if (githubWorkflows || /github\.com/.test(remote ?? "")) for (const [key, value] of Object.entries(GITHUB)) put("ci", key, value);
  put("ci", "install", INSTALL_COMMANDS[manager ?? ""]);
  put("ci", "base_branch", resolved ?? (candidates.length === 1 ? candidates[0] : void 0));
  for (const [key, value] of Object.entries(formatterFor(detectLintConfig(projectRoot), manager))) put("ci", key, value);
  const migrations = detectMigrations(projectRoot);
  if (migrations !== void 0) binding.migrations = migrations;
  return { binding, baseBranchCandidates: candidates };
}

// bin/init-answers.ts
var DEFAULTS_FILE = path8.join(path8.dirname(fileURLToPath2(import.meta.url)), "..", "defaults.yaml");
var DEFAULT_BASE_BRANCH = "main";
function unwrap(value) {
  if (isCancel(value)) {
    cancel("Cancelled");
    throw new Error("init cancelled");
  }
  return value;
}
function createPrompter() {
  return {
    text: async (question) => unwrap(await text(question)),
    select: async (question) => unwrap(await select(question)),
    confirm: async (question) => unwrap(await confirm(question))
  };
}
async function askBaseBranch(detected, prompter) {
  const { baseBranchCandidates: candidates } = detected;
  const resolved = detected.binding.ci?.base_branch;
  if (resolved !== void 0 && candidates.length <= 1) return resolved;
  if (candidates.length > 1) {
    const options = candidates.map((branch) => ({ value: branch, label: branch }));
    return prompter.select({ message: "Base branch", initialValue: resolved ?? candidates[0] ?? DEFAULT_BASE_BRANCH, options });
  }
  return prompter.text({ message: "Base branch", initialValue: DEFAULT_BASE_BRANCH });
}
function readMigratedDocument(projectRoot) {
  const current = readFileSync3(path8.join(projectRoot, PROJECT_BINDING_FILE), "utf8");
  return (0, import_yaml5.parseDocument)(migrateBindingText(current, readFileSync3(DEFAULTS_FILE, "utf8")).text);
}
async function askProduct(projectRoot, prompter) {
  const manifest = readJson(path8.join(projectRoot, "package.json")) ?? {};
  const name = await prompter.text({ message: "Product name", initialValue: manifest.name ?? path8.basename(projectRoot) });
  const description = await prompter.text({ message: "Product description", initialValue: manifest.description ?? "" });
  const language = await prompter.text({ message: "Report language (code)", initialValue: DEFAULT_LANGUAGE });
  const languageName = await prompter.text({
    message: "Report language name",
    initialValue: language === DEFAULT_LANGUAGE ? DEFAULT_LANGUAGE_NAME : languageNameOf(language)
  });
  return { name, description, language, languageName };
}
async function askInitAnswers({ detected, prompter, projectRoot }) {
  const answers = await askProduct(projectRoot, prompter);
  const options = TRACKER_CHOICES.map((value) => ({ value, label: value }));
  answers.tracker = await prompter.select({ message: "Issue tracker", initialValue: DEFAULT_TRACKER, options });
  if (answers.tracker !== DEFAULT_TRACKER) {
    answers.team = await prompter.text({ message: "Team or project key", initialValue: "my-team" });
  }
  const initialValue = answers.tracker === DEFAULT_TRACKER ? "TASK-" : "TKT-";
  answers.issuePrefix = await prompter.text({ message: "Issue id prefix, for example TKT-", initialValue });
  answers.baseBranch = await askBaseBranch(detected, prompter);
  return answers;
}
function applyInitAnswers(projectRoot, detected, answers) {
  const file = path8.join(projectRoot, PROJECT_BINDING_FILE);
  const doc = readMigratedDocument(projectRoot);
  const hasTestScript = readJson(path8.join(projectRoot, "package.json"))?.scripts?.test !== void 0;
  setInitValues(doc, { detected, answers, hasTestScript });
  parseProjectBinding(doc.toString());
  writeFileSync2(file, doc.toString());
}

// bin/package-info.ts
import { readFileSync as readFileSync4 } from "node:fs";
import path9 from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";
var PACKAGE_DIR = path9.resolve(path9.dirname(fileURLToPath3(import.meta.url)), "..");
function readPackageManifest() {
  return JSON.parse(readFileSync4(path9.join(PACKAGE_DIR, "package.json"), "utf8"));
}
function packageVersion() {
  return readPackageManifest().version;
}
function repositoryUrl() {
  return readPackageManifest().repository.url;
}

// bin/set-aside.ts
import { cpSync, existsSync as existsSync3, readdirSync as readdirSync3 } from "node:fs";
import path10 from "node:path";
var PREVIOUS_FILES = ["CLAUDE.md", "AGENTS.md", ".claude", ".codex"];
function keepPreviousFiles(projectRoot) {
  const appsDir = path10.join(projectRoot, "apps");
  const appRules = existsSync3(appsDir) ? readdirSync3(appsDir).map((app) => path10.join("apps", app, "AGENTS.md")) : [];
  const moved = [];
  for (const relative of [...PREVIOUS_FILES, ...appRules]) {
    const origin = path10.join(projectRoot, relative);
    if (!existsSync3(origin)) continue;
    cpSync(origin, path10.join(projectRoot, PREVIOUS_DIR, relative), {
      recursive: true
    });
    moved.push(`${relative} -> ${PREVIOUS_DIR}/${relative}`);
  }
  return moved;
}
function moveHarnessToPrevious(projectRoot) {
  return [setAsidePath(projectRoot, "harness")];
}
function setAsideCoreCollisions(projectRoot) {
  const collisions = sourceCollisions(projectRoot);
  const moves = collisions.map(({ path: relative }) => setAsidePath(projectRoot, relative));
  const hookNames = collisions.filter(({ kind }) => kind === "hook").map(({ name }) => name);
  const removed = dropDeclaredHooks(projectRoot, hookNames).map((name) => `${PROJECT_BINDING_FILE}: removed hook ${name}`);
  return { moves, removed };
}
function reportMoves(reporter, lines, setAside) {
  if (reporter.interactive) setAside.push(...lines);
  else for (const line of lines) reporter.warn(line);
}
function reportSetAside(reporter, setAside) {
  if (setAside.length > 0) reporter.summary(`${plural(setAside.length, "file")} set aside in ${PREVIOUS_DIR}/`, setAside);
}
function reportRemovedHooks(reporter, lines) {
  for (const line of lines) {
    if (reporter.interactive) reporter.log(line);
    else reporter.warn(line);
  }
}

// bin/update.ts
import { existsSync as existsSync5, writeFileSync as writeFileSync3 } from "node:fs";
import path13 from "node:path";

// bin/core-copy.ts
import { cpSync as cpSync2, existsSync as existsSync4, mkdirSync as mkdirSync3, rmSync as rmSync2 } from "node:fs";
import path12 from "node:path";
var CORE_ENTRIES = ["roles", "providers", "hooks", "skills", "scripts", "templates", "roles.yaml", "defaults.yaml"];
var CORE_README = "README.md";
var PREBUILT_DIR = path12.join("dist", "bin");
var NOT_CORE_FILES = ["bundle.ts", "bundle-release.ts", "fixture-project.mjs", "node_modules"];
var TEST_FILE_SUFFIX = ".test.mjs";
function isCoreSource(source) {
  const name = path12.basename(source);
  return !name.endsWith(TEST_FILE_SUFFIX) && !NOT_CORE_FILES.includes(name);
}
function writeCore(source, projectRoot) {
  const coreDir = path12.join(projectRoot, INSTALLED_CORE_DIR);
  rmSync2(coreDir, { recursive: true, force: true });
  mkdirSync3(coreDir, { recursive: true });
  for (const entry of CORE_ENTRIES) {
    cpSync2(path12.join(source, entry), path12.join(coreDir, entry), {
      recursive: true,
      filter: isCoreSource
    });
  }
  if (existsSync4(path12.join(source, CORE_README))) cpSync2(path12.join(source, CORE_README), path12.join(coreDir, CORE_README));
}
async function writeScripts({ source, binDir, usePrebuilt, logLevel }) {
  rmSync2(binDir, { recursive: true, force: true });
  const prebuilt = path12.join(source, PREBUILT_DIR);
  if (usePrebuilt && existsSync4(prebuilt)) {
    cpSync2(prebuilt, binDir, { recursive: true });
    return [];
  }
  const { bundleEntryPoints: bundleEntryPoints2 } = await Promise.resolve().then(() => (init_bundle(), bundle_exports));
  return bundleEntryPoints2({ coreDir: source, outDir: binDir, logLevel });
}

// bin/update.ts
var BIN_DIR = ".agent-factory/bin";
var VERSION_FILE = ".agent-factory/version";
var DEFAULTS_FILE2 = "defaults.yaml";
async function migrateBinding(source, projectRoot, reporter) {
  const changes = await reporter.step(
    "Migrating configuration",
    async () => existsSync5(path13.join(projectRoot, PROJECT_BINDING_FILE)) ? migrateProjectBinding(projectRoot, path13.join(source, DEFAULTS_FILE2), detectLintConfig(projectRoot)) : [],
    { tag: "migrate" }
  );
  if (!reporter.interactive) {
    for (const change of changes) reporter.warn(`${PROJECT_BINDING_FILE}: ${change}`);
    return changes;
  }
  if (changes.length === 0) return changes;
  const { total, renamed, removed, added, updated } = summarizeChanges(changes);
  reporter.summary(`${total} changes \xB7 ${renamed} renamed \xB7 ${removed} removed \xB7 ${added} added \xB7 ${updated} updated`, changes, { tag: "migrate" });
  return changes;
}
function moveSlots(projectRoot, reporter) {
  const slotMoves = migrateRenamedSlots(projectRoot);
  if (!reporter.interactive) for (const line of slotMoves) reporter.warn(line);
  else if (slotMoves.length > 0) reporter.summary(`${plural(slotMoves.length, "slot file")} moved`, slotMoves, { tag: "migrate" });
  return slotMoves;
}
async function update({ projectRoot, from, version, reporter = createReporter() }) {
  const source = from === void 0 ? PACKAGE_DIR : path13.resolve(from);
  await reporter.step("Downloading the core", async () => writeCore(source, projectRoot), { tag: "core" });
  const bundleWarnings = await reporter.step(
    "Preparing the scripts",
    async () => writeScripts({
      source,
      binDir: path13.join(projectRoot, BIN_DIR),
      usePrebuilt: from === void 0,
      logLevel: reporter.interactive ? "silent" : "warning"
    }),
    { tag: "scripts" }
  );
  if (reporter.interactive) for (const warning of bundleWarnings) reporter.warn(warning.trimEnd());
  const resolvedVersion = await reporter.step(
    "Writing the manifest and version",
    async () => {
      writeCoreManifest(projectRoot);
      const resolved = resolveVersion(from, version, packageVersion);
      writeFileSync3(path13.join(projectRoot, VERSION_FILE), `${resolved}
`);
      return resolved;
    },
    { tag: "core" }
  );
  reporter.log(`agent-factory update -> ${INSTALLED_CORE_DIR} at ${resolvedVersion}`);
  const bindingChanges = await migrateBinding(source, projectRoot, reporter);
  return [...bindingChanges, ...moveSlots(projectRoot, reporter)];
}

// bin/init.ts
var TEMPLATE_DIR = path14.join("templates", "project", "harness");
var SETUP_HINT = "agent-factory init -> open Claude and run /setup";
function writeTemplate(source, projectRoot) {
  cpSync3(path14.join(source, TEMPLATE_DIR), path14.join(projectRoot, "harness"), {
    recursive: true
  });
}
async function askBasics({ projectRoot, reporter, prompter }) {
  const detected = detectProject(projectRoot);
  let answers = defaultInitAnswers();
  if (reporter.interactive && prompter !== void 0) {
    reporter.log(detectedLine(detected), { tag: "detect" });
    answers = await askInitAnswers({ detected, prompter, projectRoot });
  }
  return { detected, answers };
}
async function writeAnswers({ projectRoot, reporter, detected, answers }) {
  try {
    await reporter.step("Writing the answers", async () => applyInitAnswers(projectRoot, detected, answers), { tag: "write" });
  } catch (error) {
    for (const file of ["project.yaml", "instructions.md"]) rmSync3(path14.join(projectRoot, "harness", file), { force: true });
    throw error;
  }
}
async function retirePreviousHarness(projectRoot, reporter, setAside) {
  if (!existsSync6(path14.join(projectRoot, PROJECT_BINDING_FILE))) return;
  const moved = await reporter.step("Setting aside the previous harness", async () => moveHarnessToPrevious(projectRoot), { tag: "write" });
  reportMoves(reporter, moved, setAside);
  const cleanup = await reporter.step("Cleaning up the old harness", async () => cleanupOldHarness({ projectRoot }), { tag: "write" });
  for (const line of [...cleanup.done, ...cleanup.toDecide]) reporter.log(line);
}
async function init({
  projectRoot,
  from,
  version,
  reporter = createReporter(),
  prompter = process.stdin.isTTY ? createPrompter() : void 0
}) {
  const started = Date.now();
  const source = from === void 0 ? PACKAGE_DIR : path14.resolve(from);
  const setAside = [];
  const basics = await askBasics({ projectRoot, reporter, prompter });
  await retirePreviousHarness(projectRoot, reporter, setAside);
  await update({ projectRoot, from, version, reporter });
  const kept = await reporter.step("Setting aside the previous files", async () => keepPreviousFiles(projectRoot), { tag: "write" });
  reportMoves(reporter, kept, setAside);
  await reporter.step("Writing the template", async () => writeTemplate(source, projectRoot), { tag: "write" });
  await writeAnswers({ projectRoot, reporter, ...basics });
  const collisions = await reporter.step("Setting aside the files named like the core", async () => setAsideCoreCollisions(projectRoot), {
    tag: "write"
  });
  reportMoves(reporter, collisions.moves, setAside);
  if (reporter.interactive) reportSetAside(reporter, setAside);
  reportRemovedHooks(reporter, collisions.removed);
  const manifest = await buildStep(projectRoot, reporter);
  const details = closingDetails(manifest, started, Date.now());
  reporter.outro(reporter.interactive ? "Next: open Claude and run /setup" : SETUP_HINT, details);
}

// bin/release-tags.ts
function remoteOf(url) {
  return url.replace(/^git\+/, "");
}
function releaseTagIn(refs) {
  return refs.split("\n").map((line) => line.match(/refs\/tags\/(v\d+\.\d+\.\d+)$/)?.[1]).find(Boolean);
}

// bin/release.ts
function latestTag(url, run) {
  const remote = remoteOf(url);
  const result = run("git", ["ls-remote", "--tags", "--refs", "--sort=-v:refname", remote, "v*"], {
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }
  });
  const tag = result.status === 0 ? releaseTagIn(String(result.stdout)) : void 0;
  if (tag === void 0) throw new Error(`cannot read release tags from ${remote}`);
  return tag;
}
function relaunch({ command, tag, cwd, env, run }) {
  const result = run("npx", ["--yes", `${repositoryUrl()}#${tag}`, command, tag], {
    cwd,
    stdio: "inherit",
    env: { ...env, AGENT_FACTORY_TAG: tag },
    shell: process.platform === "win32"
  });
  process.exitCode = result.error !== void 0 || result.status === null ? 1 : result.status;
}

// bin/update-command.ts
async function runUpdate(installation) {
  const { projectRoot, reporter } = installation;
  const started = Date.now();
  const changes = await update(installation);
  const setAside = [];
  const collisions = await reporter.step("Setting aside the files named like the core", async () => setAsideCoreCollisions(projectRoot), {
    tag: "write"
  });
  reportMoves(reporter, collisions.moves, setAside);
  if (reporter.interactive) reportSetAside(reporter, setAside);
  reportRemovedHooks(reporter, collisions.removed);
  const manifest = await buildStep(projectRoot, reporter);
  await checkStep(projectRoot, reporter);
  reporter.outro(reporter.interactive ? updateNextStep(changes) : void 0, closingDetails(manifest, started, Date.now()));
}

// bin/agent-factory.ts
async function main(argv, cwd = process.cwd(), { env = process.env, run = spawnSync4, reporter = createReporter({ env }) } = {}) {
  const { command, from, version } = parseArguments(argv);
  const installs = command === "init" || command === "update";
  const isRelaunchedChild = version !== void 0 && env.AGENT_FACTORY_TAG === version;
  if (installs && !isRelaunchedChild) {
    reporter.intro(version === void 0 && from === void 0 ? void 0 : resolveVersion(from, version, packageVersion), cwd);
  }
  const projectRoot = repositoryRoot(cwd);
  let tag = version;
  if (installs && from === void 0) {
    tag ??= latestTag(repositoryUrl(), run);
    if (env.AGENT_FACTORY_TAG !== tag) return relaunch({ command, tag, cwd: projectRoot, env, run });
  }
  if (command === "init") return init({ projectRoot, from, version: tag, reporter });
  if (command === "update") return runUpdate({ projectRoot, from, version: tag, reporter });
  if (command === "build") return build({ projectRoot, reporter });
  return check({ projectRoot, reporter });
}
if (process.argv[1] !== void 0 && import.meta.url === pathToFileURL2(realpathSync(process.argv[1])).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    const { message, fix } = error;
    createReporter().error(`agent-factory: ${message}${fix === void 0 ? "" : `
${fix}`}`);
    process.exitCode = 1;
  }
}
export {
  main
};
