const { Project, SyntaxKind } = require('ts-morph');
const fs = require('fs');
const path = require('path');

const project = new Project({
  tsConfigFilePath: 'tsconfig.json',
});

const servicesDir = path.join(__dirname, 'src', 'services');
const files = fs.readdirSync(servicesDir).filter(f => f.endsWith('.ts'));

for (const file of files) {
  const sourceFile = project.getSourceFileOrThrow(path.join(servicesDir, file));
  
  // Remove import of 'api'
  const imports = sourceFile.getImportDeclarations();
  for (const imp of imports) {
    const moduleSpecifier = imp.getModuleSpecifierValue();
    if (moduleSpecifier === '@/lib/axios') {
      imp.remove();
    } else if (moduleSpecifier === '@/lib/supabase') {
      // Remove 'isSupabaseConfigured' from the import
      const namedImports = imp.getNamedImports();
      for (const named of namedImports) {
        if (named.getName() === 'isSupabaseConfigured') {
          named.remove();
        }
      }
      if (imp.getNamedImports().length === 0 && !imp.getDefaultImport()) {
        imp.remove();
      }
    }
  }

  // Find and remove if (!isSupabaseConfigured) statements
  const ifStatements = sourceFile.getDescendantsOfKind(SyntaxKind.IfStatement);
  for (const ifStmt of ifStatements) {
    // Check if we already removed it in a parent iteration
    if (ifStmt.wasForgotten()) continue;
    
    const expression = ifStmt.getExpression();
    if (expression.getKind() === SyntaxKind.PrefixUnaryExpression) {
      if (expression.getText() === '!isSupabaseConfigured') {
        ifStmt.remove();
      }
    } else if (expression.getKind() === SyntaxKind.Identifier) {
      if (expression.getText() === 'isSupabaseConfigured') {
         // if (isSupabaseConfigured) { ... } else { ... }
         // We would want to unwrap the if block and remove the else block.
         // Let's keep it simple: we know our code mostly uses `if (!isSupabaseConfigured)`
      }
    }
  }

  // Remove `console.log('[getListings] isSupabaseConfigured:', isSupabaseConfigured);`
  const callExpressions = sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression);
  for (const call of callExpressions) {
    if (call.wasForgotten()) continue;
    if (call.getExpression().getText() === 'console.log') {
      const args = call.getArguments();
      if (args.length > 1 && args[1].getText() === 'isSupabaseConfigured') {
        // Get the parent statement (ExpressionStatement)
        const parent = call.getParentIfKind(SyntaxKind.ExpressionStatement);
        if (parent) parent.remove();
      }
    }
  }

  sourceFile.saveSync();
  console.log(`Refactored ${file}`);
}
