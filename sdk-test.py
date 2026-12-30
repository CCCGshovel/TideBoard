"""Optional independent client for local-test.cjs. Install mcp 1.x in the test environment only."""
import sys,json,asyncio
from mcp import ClientSession,StdioServerParameters
from mcp.client.stdio import stdio_client
async def main():
    async with stdio_client(StdioServerParameters(**json.loads(sys.argv[1]))) as streams:
        async with ClientSession(*streams) as client:
            init=await client.initialize()
            ls=await client.list_tools()
            assert len(ls.tools)==4 and all(t.annotations.readOnlyHint for t in ls.tools)
            print("SDK negotiated",init.protocolVersion,init.serverInfo.name)
            codes=set()
            for key, args in [('get_outline',{}),('get_storyboard',{}),('get_range',{'section':'转场'}),('get_current_shot',{})]:
                response=await client.call_tool(key,args)
                assert not response.isError
                data=json.loads(response.content[0].text.split('\n')[1])
                assert data['frame']==155 and data['revision']==3
                codes.add(data['receipt'])
                print(key,data['receipt'])
            assert len(codes)==4
asyncio.run(main())
