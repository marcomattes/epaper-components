// Mechanical enforcement of AGENTS.md hard rule #6: a component attaches
// document and window listeners through `onGlobal()`, which registers the
// removal with the host's cleanup registry. A direct `addEventListener` on a
// global target leaks one listener per mount unless someone remembers the
// matching removal by hand.

const GLOBAL_TARGETS = new Set(['document', 'window', 'globalThis', 'self']);

/** Properties that lead from any node to a global target. */
const GLOBAL_PROPERTIES = new Set(['document', 'ownerDocument', 'defaultView']);

function isGlobalTarget(node) {
  if (node.type === 'TSNonNullExpression' || node.type === 'ChainExpression') {
    return isGlobalTarget(node.expression);
  }
  if (node.type === 'Identifier') return GLOBAL_TARGETS.has(node.name);
  return node.type === 'MemberExpression' && GLOBAL_PROPERTIES.has(node.property.name);
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require document/window listeners in components to be attached with onGlobal() so they are removed on disconnect.',
    },
    schema: [],
    messages: {
      direct:
        'Attach global listeners with onGlobal(this, target, type, fn) from core/dom.ts and tear them down via runCleanups(this) — AGENTS.md hard rule #6; a direct addEventListener leaks on every re-mount.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        const direct =
          callee.type === 'Identifier'
            ? callee.name === 'addEventListener'
            : callee.type === 'MemberExpression' &&
              callee.property.name === 'addEventListener' &&
              isGlobalTarget(callee.object);
        if (direct) context.report({ node, messageId: 'direct' });
      },
    };
  },
};
