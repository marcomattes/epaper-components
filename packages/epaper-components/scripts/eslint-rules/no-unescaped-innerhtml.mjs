// Mechanical enforcement of AGENTS.md hard rule #1: every value that reaches
// an HTML sink must go through `esc()`. Skipping it is an XSS vector the
// moment the interpolated expression stops being compile-time-safe data —
// which is exactly the kind of change a future refactor can introduce without
// anyone noticing, since the string still looks fine in review.
//
// The rule works from the sink backwards. It follows the markup expression
// through concatenation, conditionals, local variables, arrays, `.map()`
// callbacks and functions of the same module, and reports every leaf it cannot
// prove safe. The default is "unsafe": a shape the rule does not understand is
// reported, not waved through. Proven safe are
//
//   - string and number literals
//   - calls to the imported `esc()` / `iconSvg()` and the `html` tagged template
//   - expressions whose TypeScript type is a number or a boolean
//   - parameters of a module-private function or method, when every call in the
//     file passes something safe
//
// An `eslint-disable-next-line` with a reason is the way out for the rest.
import ts from 'typescript';

const SAFE_CALLEES = new Set(['esc', 'iconSvg']);

/** Properties that parse what is assigned to them. */
const SINK_PROPERTIES = new Set(['innerHTML', 'outerHTML']);

/** Methods that parse an argument, mapped to that argument's position. */
const SINK_METHODS = new Map([
  ['insertAdjacentHTML', 1],
  ['createContextualFragment', 0],
  ['parseFromString', 0],
  ['setHTMLUnsafe', 0],
]);

/** Array methods returning a subset or reordering of the array they are called on. */
const ARRAY_PASS_THROUGH = new Set(['filter', 'slice', 'reverse']);

const NUMBER_OR_BOOLEAN = ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike;

const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

/** The property name of `a.b` / `a['b']`, or null when it is not static. */
function propertyName(node) {
  if (node.type !== 'MemberExpression') return null;
  if (!node.computed) return node.property.name ?? null;
  return node.property.type === 'Literal' ? String(node.property.value) : null;
}

/** Strip the TypeScript and parenthesis-like wrappers that do not change the value. */
function unwrap(node) {
  let current = node;
  while (
    current &&
    [
      'TSAsExpression',
      'TSNonNullExpression',
      'TSSatisfiesExpression',
      'TSTypeAssertion',
      'ChainExpression',
    ].includes(current.type)
  ) {
    current = current.expression;
  }
  return current;
}

/** Expressions that hand one of their operands on unchanged. */
const SELECTING_TYPES = new Set([
  'ConditionalExpression',
  'LogicalExpression',
  'TSAsExpression',
  'TSNonNullExpression',
]);

/** Parents that make an expression the whole value of a variable or a return. */
const WHOLE_VALUE_PARENTS = new Set([
  'ReturnStatement',
  'VariableDeclarator',
  'AssignmentExpression',
  'ArrowFunctionExpression',
]);

/**
 * Where to report offenders found behind a variable or a function. One that is
 * interpolated into markup over there has to be escaped over there. One that is
 * the whole value (`const status = this._status()`) is only a problem where it
 * gets interpolated, so the reference is what gets reported.
 */
function attribute(offenders, reference) {
  return offenders.map((offender) => {
    let { parent } = offender;
    while (SELECTING_TYPES.has(parent.type)) parent = parent.parent;
    return WHOLE_VALUE_PARENTS.has(parent.type) ? reference : offender;
  });
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require every dynamic value that reaches an HTML sink (innerHTML, outerHTML, insertAdjacentHTML, createContextualFragment, DOMParser) to be escaped with esc()/iconSvg() or built through the html tagged template.',
    },
    schema: [],
    messages: {
      unescaped:
        'This value reaches an HTML sink ({{sink}}) without being escaped. Wrap it in esc() (see core/dom.ts) — AGENTS.md hard rule #1; skipping it is an XSS vector.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const services = sourceCode.parserServices;
    /** Every call in the file by callee name, for tracing parameters to their arguments. */
    const callsByName = new Map();
    /** Function-like nodes of the file by the name they are callable under. */
    const functionsByName = new Map();
    const sinks = [];
    const reported = new Set();
    let visited = new Set();

    const collect = (map, name, node) => {
      if (!name) return;
      if (map.has(name)) map.get(name).push(node);
      else map.set(name, [node]);
    };

    function variableOf(identifier) {
      let scope = sourceCode.getScope(identifier);
      while (scope) {
        const found = scope.set.get(identifier.name);
        if (found) return found;
        scope = scope.upper;
      }
      return null;
    }

    /** The name an import was exported under, or the identifier itself when unresolved. */
    function importedName(identifier) {
      const definition = variableOf(identifier)?.defs[0];
      if (!definition) return identifier.name;
      if (definition.type !== 'ImportBinding') return null;
      return definition.node.imported?.name ?? null;
    }

    function isNumberOrBoolean(node) {
      if (!services?.program) return false;
      const type = services.getTypeAtLocation(node);
      const members = type.isUnion() ? type.types : [type];
      return members.every((member) => (member.flags & NUMBER_OR_BOOLEAN) !== 0);
    }

    /** Offending leaves of every value a function can return. */
    function returnedOffenders(fn, visit) {
      if (fn.body.type !== 'BlockStatement') return visit(fn.body);
      const offenders = [];
      const walk = (node) => {
        if (node.type === 'ReturnStatement') {
          if (node.argument) offenders.push(...visit(node.argument));
          return;
        }
        // A nested function's returns are its own.
        if (FUNCTION_TYPES.has(node.type)) return;
        for (const key of sourceCode.visitorKeys[node.type] ?? []) {
          for (const child of [node[key]].flat()) if (child) walk(child);
        }
      };
      walk(fn.body);
      return offenders;
    }

    /** A same-file function the call resolves to: `fn()`, `this.fn()` or `Class.fn()`. */
    function localFunction(callee) {
      if (callee.type === 'Identifier') {
        const definition = variableOf(callee)?.defs[0];
        if (definition?.type === 'FunctionName') return definition.node;
        const init = definition?.type === 'Variable' ? definition.node.init : null;
        return init && FUNCTION_TYPES.has(init.type) ? init : null;
      }
      const owner = callee.object?.type;
      if (owner !== 'ThisExpression' && owner !== 'Identifier') return null;
      const candidates = functionsByName.get(propertyName(callee)) ?? [];
      return candidates.length === 1 ? candidates[0] : null;
    }

    function parameterOffenders(node, definition) {
      const fn = definition.node;
      const index = fn.params.indexOf(definition.name);
      const isMethod = fn.parent.type === 'MethodDefinition';
      const name = isMethod ? fn.parent.key.name : (fn.id?.name ?? fn.parent.id?.name);
      const isPrivate = isMethod
        ? fn.parent.accessibility === 'private' || fn.parent.key.type === 'PrivateIdentifier'
        : !/^Export/.test((fn.id ? fn : fn.parent.parent)?.parent?.type ?? '');
      const calls = callsByName.get(name) ?? [];
      // Destructured, defaulted, public or never called by name: unknown input.
      if (index === -1 || !isPrivate || calls.length === 0) return [node];
      return calls.flatMap((call) => {
        const spread = call.arguments.slice(0, index + 1).some((a) => a.type === 'SpreadElement');
        if (spread) return [node];
        const argument = call.arguments[index];
        return argument ? markupOffenders(argument) : [];
      });
    }

    /** Follow a local variable to every value ever written to it. */
    function identifierOffenders(node, visit) {
      const variable = variableOf(node);
      const definition = variable?.defs[0];
      if (!definition) return node.name === 'undefined' ? [] : [node];
      if (visited.has(variable)) return [];
      visited.add(variable);
      const writes = variable.references.filter((r) => r.isWrite());
      const written = writes.flatMap((r) => {
        const target = r.identifier.parent;
        const direct =
          (target.type === 'VariableDeclarator' && target.id === r.identifier) ||
          (target.type === 'AssignmentExpression' && target.left === r.identifier);
        return direct && r.writeExpr ? attribute(visit(r.writeExpr), node) : [node];
      });
      if (definition.type === 'Parameter')
        return [...parameterOffenders(node, definition), ...written];
      if (definition.type !== 'Variable') return [node];
      return written;
    }

    /** Elements handed to `list.push()` / `list.unshift()` anywhere in the file. */
    function pushedOffenders(identifier) {
      return variableOf(identifier).references.flatMap((reference) => {
        const member = reference.identifier.parent;
        if (member.type !== 'MemberExpression' || member.object !== reference.identifier) return [];
        const call = member.parent;
        if (['push', 'unshift'].includes(propertyName(member)) && call.type === 'CallExpression') {
          return call.arguments.flatMap((argument) => elementOffenders(argument));
        }
        // `list[i] = value`
        if (member.computed && call.type === 'AssignmentExpression' && call.left === member) {
          return markupOffenders(call.right);
        }
        return [];
      });
    }

    const elementOffenders = (element) => {
      if (!element) return [];
      return element.type === 'SpreadElement'
        ? arrayOffenders(element.argument)
        : markupOffenders(element);
    };

    /** Offending leaves among the elements of an array expression. */
    function arrayOffenders(raw) {
      const node = unwrap(raw);
      if (node.type === 'ArrayExpression') return node.elements.flatMap(elementOffenders);
      if (node.type === 'Identifier') {
        const seen = visited.has(variableOf(node));
        const offenders = identifierOffenders(node, arrayOffenders);
        return seen || offenders.length > 0 ? offenders : pushedOffenders(node);
      }
      if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
        const method = propertyName(node.callee);
        if (ARRAY_PASS_THROUGH.has(method)) return arrayOffenders(node.callee.object);
        // `items.map(cb)` and `Array.from(source, cb)`
        const callback = node.arguments.at(-1);
        const maps = method === 'map' || (method === 'from' && node.arguments.length === 2);
        if (maps && callback && FUNCTION_TYPES.has(callback.type)) {
          return returnedOffenders(callback, markupOffenders);
        }
      }
      return [node];
    }

    function callOffenders(node) {
      const { callee } = node;
      if (callee.type === 'Identifier' && SAFE_CALLEES.has(importedName(callee))) return [];
      // `String(x)` is as safe as `x`.
      if (callee.type === 'Identifier' && callee.name === 'String') {
        return node.arguments.flatMap(elementOffenders);
      }
      if (propertyName(callee) === 'join') {
        const separator = node.arguments[0];
        return [...arrayOffenders(callee.object), ...(separator ? markupOffenders(separator) : [])];
      }
      const fn = localFunction(callee);
      if (!fn) return [node];
      if (visited.has(fn)) return [];
      visited.add(fn);
      return attribute(returnedOffenders(fn, markupOffenders), node);
    }

    /** Every leaf of a markup expression that cannot be proven safe. */
    function markupOffenders(raw) {
      const node = unwrap(raw);
      switch (node.type) {
        case 'Literal':
          return [];
        case 'TemplateLiteral':
          return node.expressions.flatMap(markupOffenders);
        case 'TaggedTemplateExpression':
          return node.tag.type === 'Identifier' && importedName(node.tag) === 'html' ? [] : [node];
        case 'ConditionalExpression':
          return [...markupOffenders(node.consequent), ...markupOffenders(node.alternate)];
        case 'LogicalExpression':
          // The left side of `&&` only surfaces when it is falsy, i.e. not markup.
          if (node.operator === '&&') return markupOffenders(node.right);
          return [...markupOffenders(node.left), ...markupOffenders(node.right)];
        case 'BinaryExpression':
          if (node.operator === '+') {
            return [...markupOffenders(node.left), ...markupOffenders(node.right)];
          }
          return []; // arithmetic and comparisons yield numbers and booleans
        default:
          break;
      }
      if (isNumberOrBoolean(node)) return [];
      if (node.type === 'CallExpression') return callOffenders(node);
      if (node.type === 'Identifier') return identifierOffenders(node, markupOffenders);
      return [node];
    }

    const registerFunction = (node) => {
      const { parent } = node;
      if (['MethodDefinition', 'PropertyDefinition'].includes(parent.type)) {
        collect(functionsByName, parent.key.name, node);
      }
    };

    return {
      FunctionExpression: registerFunction,
      ArrowFunctionExpression: registerFunction,
      AssignmentExpression(node) {
        const name = propertyName(node.left);
        if (SINK_PROPERTIES.has(name)) sinks.push({ sink: name, value: node.right });
      },
      CallExpression(node) {
        const callee = unwrap(node.callee);
        const name = callee.type === 'Identifier' ? callee.name : propertyName(callee);
        collect(callsByName, name, node);
        const value = node.arguments[SINK_METHODS.get(name)];
        if (value) sinks.push({ sink: name, value });
      },
      // Resolved at the end, once every call and function of the file is known.
      'Program:exit'() {
        for (const { sink, value } of sinks) {
          visited = new Set();
          for (const node of markupOffenders(value)) {
            if (reported.has(node)) continue;
            reported.add(node);
            context.report({ node, messageId: 'unescaped', data: { sink } });
          }
        }
      },
    };
  },
};
