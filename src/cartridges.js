// The public Pages build replaces this module before Vite resolves any ROM.
export default import.meta.glob('../game/*.{md,bin,gen,smd,smc,MD,BIN,SMD,SMC}', {
  query: '?url',
  import: 'default',
  eager: true,
})
