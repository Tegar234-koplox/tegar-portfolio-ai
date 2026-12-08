let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => input += chunk);
process.stdin.on('end', () => {
  const report = JSON.parse(input.slice(input.indexOf('{')));
  const audit = report.audit || report;
  console.log(JSON.stringify({ metadata: audit.metadata, error: report.error, changes: report.added || report.changed ? { added: report.added, changed: report.changed, removed: report.removed } : undefined,
    packages: Object.values(report.vulnerabilities || report.audit?.vulnerabilities || {}).map(item => ({ name: item.name, severity: item.severity, direct: item.isDirect, range: item.range, fix: item.fixAvailable, advisories: item.via.filter(v => typeof v !== 'string').map(v => ({ id: v.url.split('/').pop(), title: v.title, severity: v.severity })) })) }, null, 2));
  process.exitCode = report.error ? 2 : audit.metadata?.vulnerabilities?.total ? 1 : 0;
});
