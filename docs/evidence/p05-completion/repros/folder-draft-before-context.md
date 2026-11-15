# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: flows.spec.ts >> a typed folder draft blocks header navigation until explicitly discarded
- Location: tests/e2e/sync/flows.spec.ts:665:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('dialog', { name: '离开密码库？', exact: true })
Expected: visible
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('dialog', { name: '离开密码库？', exact: true }) with timeout 20000ms
  - waiting for getByRole('dialog', { name: '离开密码库？', exact: true })

```

```yaml
- banner:
  - link "Keyora 首页":
    - /url: /vault
    - text: Keyora
  - text: p05-50cff17272599fad@example.com
  - button "退出此设备"
- navigation "主导航":
  - link "密码库":
    - /url: /vault
  - link "账户安全":
    - /url: /account/security
- main:
  - region "账户安全":
    - heading "账户安全" [level=1]
    - paragraph: 按需修改登录密码，管理已登录的设备。
    - region "修改登录密码":
      - heading "修改登录密码" [level=2]
      - paragraph: 登录密码只用于账户登录，不会更改密码库主密码。
      - text: 当前登录密码
      - textbox "当前登录密码"
      - text: 新登录密码
      - textbox "新登录密码"
      - paragraph: 至少 12 个字符。修改成功后，其他设备会退出登录。
      - text: 确认新登录密码
      - textbox "确认新登录密码"
      - button "更新登录密码"
  - region "登录设备":
    - heading "登录设备" [level=2]
    - paragraph: 退出所有设备后，其他设备需要重新登录。
    - button "退出所有设备"
```

# Test source

```ts
  578 |       expect((await admin.get("/api/v1/vault")).status()).toBe(200);
  579 |       expect(await (await admin.get("/api/v1/vault")).json()).toBeNull();
  580 |       expect((await snapshot(page))?.objects).toHaveLength(1);
  581 |     } finally {
  582 |       await context.close();
  583 |     }
  584 |   } finally {
  585 |     await admin.dispose();
  586 |   }
  587 | });
  588 | 
  589 | test("an admitted save blocks category changes until acknowledgement without stale editor resurrection", async ({
  590 |   page,
  591 |   member,
  592 | }) => {
  593 |   await setup(page, member);
  594 |   await createRecord(page, { name: "保存中切换分类", password: secret });
  595 |   await selectRecord(page, "保存中切换分类");
  596 |   await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  597 |   await page.getByLabel("名称", { exact: true }).fill("已经提交但迟到的内容");
  598 |   let writes = 0;
  599 |   let release = () => {};
  600 |   let admitted = () => {};
  601 |   const held = new Promise<void>((resolve) => {
  602 |     release = resolve;
  603 |   });
  604 |   const committed = new Promise<void>((resolve) => {
  605 |     admitted = resolve;
  606 |   });
  607 |   await page.context().route("**/api/v1/vault/batches", async (route) => {
  608 |     writes++;
  609 |     const response = await route.fetch();
  610 |     expect(response.status()).toBe(200);
  611 |     admitted();
  612 |     await held;
  613 |     await route.fulfill({ response });
  614 |   });
  615 |   try {
  616 |     await page.getByRole("button", { name: "保存账号", exact: true }).click();
  617 |     await committed;
  618 |     const mobileCategory = page.getByLabel("手机分类", { exact: true });
  619 |     if (await mobileCategory.isVisible())
  620 |       await expect(mobileCategory).toBeDisabled();
  621 |     else
  622 |       await expect(
  623 |         page.getByRole("button", { name: /^回收站/ }).first(),
  624 |       ).toBeDisabled();
  625 |     await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
  626 |       "已经提交但迟到的内容",
  627 |     );
  628 |     await expect(
  629 |       page.getByRole("heading", { name: "编辑账号", exact: true }),
  630 |     ).toBeVisible();
  631 |     await expect(page.getByRole("dialog")).toHaveCount(0);
  632 |     release();
  633 |     await expect(
  634 |       page.getByRole("button", { name: "刷新密码库", exact: true }),
  635 |     ).toBeEnabled();
  636 |     await expect(
  637 |       page.getByRole("heading", { name: "编辑账号", exact: true }),
  638 |     ).toHaveCount(0);
  639 |     await expect(
  640 |       page
  641 |         .getByRole("region", { name: "账号详情", exact: true })
  642 |         .getByText("已经提交但迟到的内容", { exact: true }),
  643 |     ).toBeVisible();
  644 |     await category(page, "trash");
  645 |     await expect(
  646 |       page.getByRole("heading", { name: "回收站", exact: true }),
  647 |     ).toBeVisible();
  648 |     await expect(
  649 |       page.getByRole("heading", { name: "编辑账号", exact: true }),
  650 |     ).toHaveCount(0);
  651 |     await expect(
  652 |       page.getByRole("region", { name: "账号详情", exact: true }),
  653 |     ).toHaveCount(0);
  654 |     const saved = await snapshot(page);
  655 |     expect(saved?.vaultRevision).toBe(2);
  656 |     expect(saved?.objects).toHaveLength(1);
  657 |     expect(saved?.objects[0]?.revision).toBe(2);
  658 |     expect(writes).toBe(1);
  659 |   } finally {
  660 |     release();
  661 |     await page.context().unroute("**/api/v1/vault/batches");
  662 |   }
  663 | });
  664 | 
  665 | test("a typed folder draft blocks header navigation until explicitly discarded", async ({
  666 |   page,
  667 |   member,
  668 | }) => {
  669 |   await setup(page, member);
  670 |   await page.getByRole("button", { name: "新增文件夹", exact: true }).click();
  671 |   const name = page.getByLabel("文件夹名称", { exact: true });
  672 |   await name.fill("虚构未保存的文件夹");
  673 |   await page.getByRole("link", { name: "账户安全", exact: true }).click();
  674 |   const dialog = page.getByRole("dialog", {
  675 |     name: "离开密码库？",
  676 |     exact: true,
  677 |   });
> 678 |   await expect(dialog).toBeVisible();
      |                        ^ Error: expect(locator).toBeVisible() failed
  679 |   await dialog.getByRole("button", { name: "取消", exact: true }).click();
  680 |   await expect(page).toHaveURL(/\/vault$/);
  681 |   await expect(name).toHaveValue("虚构未保存的文件夹");
  682 |   await page.getByRole("link", { name: "账户安全", exact: true }).click();
  683 |   await dialog.getByRole("button", { name: "放弃并离开", exact: true }).click();
  684 |   await expect(page).toHaveURL(/\/account\/security$/);
  685 |   await page.getByRole("link", { name: "密码库", exact: true }).click();
  686 |   await expect(
  687 |     page.getByRole("heading", { name: "密码库已锁定", exact: true }),
  688 |   ).toBeVisible();
  689 |   await unlock(page);
  690 |   await expect(page.getByLabel("文件夹名称", { exact: true })).toHaveCount(0);
  691 |   await expect(
  692 |     page.getByText("虚构未保存的文件夹", { exact: true }),
  693 |   ).toHaveCount(0);
  694 |   expect((await snapshot(page))?.objects).toHaveLength(0);
  695 | });
  696 | 
```