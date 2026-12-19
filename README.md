# BSCScan Graph

Graphs BEP-20 (BNB's ERC-20) Transactions from exported advanced filters from BscScan (Probably works for other *Scan exports). This is a Typescript / ViteJS application. A small Vite plugin (`vite.config.ts`) reads the CSV exports in `data/` and serves them to the app as one `data.json`.

## Running

1. Put BscScan CSV exports in `data/` (advanced filter exports with "Date Time (UTC)" shown, or token page exports).
2. `npm install`, then `npm run dev` and open the printed URL. Adding or changing a CSV reloads the page.
3. `npm run build` writes a static site with the data bundled into `dist/`; `npm run preview` serves it.

## Sources I used

- [June 11, 2021 - June 13, 2021 ZOO Largest Buyers](https://youtu.be/8-fugWMBwCg?si=cmJjE2_qHDDcwJAQ&t=464)
- [June 11, 2021 - June 13, 2021 ZOO Transactions involving team wallets](https://bscscan.com/advanced-filter?txntype=2&age=2021-06-11T00%3a00%7e2021-06-13T13%3a42&fadd=0x24670241d16c6bf56489b090e02cb863bd82d105%2c0xcb05a5c6844af14e0e0191b16395297cc41a6159%2c0xcc2e3be672243bedce87b9adbf9a45d58bb89fc1%2c0xdc0b4f54a56d5bd18affcb06b8ecf135767ef420%2c0xb371f269389f035dcb67b277a8d457abe31b9801&tadd=0x24670241d16c6bf56489b090e02cb863bd82d105%2c0xcb05a5c6844af14e0e0191b16395297cc41a6159%2c0xcc2e3be672243bedce87b9adbf9a45d58bb89fc1%2c0xdc0b4f54a56d5bd18affcb06b8ecf135767ef420%2c0xb371f269389f035dcb67b277a8d457abe31b9801&ps=100&p=2)
- [Same timeframe on on locally hosted app](http://localhost:5173/?date=start&start=1623384000000&end=1623556740000&asset=ZOO%28ZOO%29&count=0&onlyTeams=true&dangleCount=2)

## Notes

- None of the transactions I used for my analysis are uploaded to the repository, didn't want to mess with licesnsing issues that might arise.
- The format provided by BSCScan is not good. By default the export lists out dates as "Age" or "days ago", which is frustrating, and almost seems malicious. Swapping age to Date Time (UTC) made things better. Amounts are exported in a human readable format as well which is frustrating (i.e. 1.28 T, 4.32 B, 7 M). So accuracy is lost for higher-level transactions. This info is only visable in the browser, or presumably via API.
    - This could potentailly be mitigated with using a chrome extension to parse the data instead of exporting. 
    - There is a different export type with slightly different fields when exporting from a users transactions. Date time field has a different field name, but mostly the same otherwise.
- I think tables of 1,000 of rows are one of the worst ways to view data. However, figuring out how to graph information isn't always straight forward. Having a graph with 1,000 of edges is just as unreadable as a table, so filtering needs to be done. 
    - Start / End time filtering is obvious.
    - In some exports I got different tokens, I wanted to see how swaps worked. But in the end only showing one token proved more readable. 
    - I also added the ability to filter out the lowest N transactions (with 0 disabling that), that made the graph more readable for sure.
    - I used the above video from Coffeezilla to identify what were aledged by him to be team wallets. I was not able to independently confirm that, but certainly manly of those wallets were highly active during the stealth drop.
    - I also messed around with filtering out nodes that had less than N edges, because I was primarily interested in how wallets connected to eachother.
- Originally, I tried using a CSV parsing library in JavaScript, but I couldn't quite figure out how to get it to give me good results, so I dropped it in favor of Python. Kind of makes the whole build process a bit weird.
- Because 1) no transactions being uploaded 2) python / javascript dependency, I chose not to make a GitHub page. That would probably be the ideal.

## SI/AI Disclosure

- Minimal SI/AI was used in the production of this project to stay in line with my courses SI/AI policy. I did use google / claude to ask some questions about how cytoscape, javascript, vitejs worked when I had questions, but this project was organized / written by me (I think that unfortunately shows haha).





