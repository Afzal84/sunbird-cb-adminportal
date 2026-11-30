import { TestBed } from '@angular/core/testing'
import { Component } from '@angular/core'
import { Location } from '@angular/common'
import { provideLocationMocks } from '@angular/common/testing'
import { provideRouter, Router, withRouterConfig } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { AuthKeycloakService, ConfigurationsService } from '@sunbird-cb/utils-v2'

import { GeneralGuard, spvAdminOnlyGuard } from './general.guard'

describe('GeneralGuard', () => {
  let guard: GeneralGuard
  let configSvc: any
  const router = {
    parseUrl: jest.fn((url: string) => ({ url })),
    navigateByUrl: jest.fn(),
  }
  const authSvc = { force_logout: jest.fn() }
  const state: any = { url: '/app/home' }

  beforeEach(() => {
    jest.clearAllMocks()
    configSvc = {
      userProfile: { userId: 'u1' },
      instanceConfig: { disablePidCheck: false },
      hasAcceptedTnc: true,
      profileDetailsStatus: true,
      userRoles: new Set(['admin']),
      restrictedFeatures: new Set(['restricted']),
    }
    TestBed.configureTestingModule({
      providers: [
        GeneralGuard,
        { provide: Router, useValue: router },
        { provide: ConfigurationsService, useValue: configSvc },
        { provide: AuthKeycloakService, useValue: authSvc },
      ],
    })
    guard = TestBed.inject(GeneralGuard)
  })

  it('should be created', () => {
    expect(guard).toBeTruthy()
  })

  it('should allow when user has required role and feature is not restricted', async () => {
    const result = await guard.canActivate({ data: { requiredRoles: ['admin'], requiredFeatures: ['x'] } } as any, state)
    expect(result).toBe(true)
  })

  it('should redirect to invalid-user when user profile is null', async () => {
    configSvc.userProfile = null
    const result = await guard.canActivate({ data: {} } as any, state)
    expect(router.parseUrl).toHaveBeenCalledWith('/app/invalid-user')
    expect(result).toEqual({ url: '/app/invalid-user' })
  })

  it('should redirect to /page/home when required role is missing', async () => {
    const result = await guard.canActivate({ data: { requiredRoles: ['super'] } } as any, state)
    expect(result).toEqual({ url: '/page/home' })
  })

  it('should redirect to /app/home when a required feature is restricted', async () => {
    const result = await guard.canActivate({ data: { requiredFeatures: ['restricted'] } } as any, state)
    expect(result).toEqual({ url: '/app/home' })
  })

  it('should logout and deny when unmapped user is deleted', async () => {
    configSvc.unMappedUser = { isDeleted: true }
    const result = await guard.canActivate({ data: {} } as any, state)
    expect(router.navigateByUrl).toHaveBeenCalledWith('/error-access-forbidden')
    expect(authSvc.force_logout).toHaveBeenCalled()
    expect(result).toBe(false)
  })

  it('hasRole should match roles case-insensitively', () => {
    expect(guard.hasRole(['ADMIN'])).toBe(true)
    expect(guard.hasRole(['other'])).toBe(false)
  })
})

describe('spvAdminOnlyGuard', () => {
  @Component({ template: 'directory', standalone: true })
  class DirectoryStubComponent { }

  @Component({ template: 'providers', standalone: true })
  class ProvidersStubComponent { }

  @Component({ template: 'configure provider', standalone: true })
  class ConfigureProviderStubComponent { }

  @Component({ template: 'page not found', standalone: true })
  class NotFoundStubComponent { }

  let loadMarketplace: jest.Mock

  const open = async (userRoles: Set<string> | null, url: string) => {
    loadMarketplace = jest.fn(() => Promise.resolve([
      { path: '', component: ProvidersStubComponent },
      { path: 'onboard-partner', component: ConfigureProviderStubComponent },
      { path: 'configure-provider', component: ConfigureProviderStubComponent },
    ]))
    TestBed.resetTestingModule()
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigurationsService, useValue: { userRoles } },
        provideRouter(
          [
            {
              path: 'app/home',
              children: [
                { path: 'directory', component: DirectoryStubComponent },
                { path: 'marketplace-providers', canMatch: [spvAdminOnlyGuard], loadChildren: loadMarketplace },
              ],
            },
            { path: '**', component: NotFoundStubComponent },
          ],
          withRouterConfig({ urlUpdateStrategy: 'eager' }),
        ),
        provideLocationMocks(),
      ],
    })
    const harness = await RouterTestingHarness.create()
    await harness.navigateByUrl(url)
    return { page: harness.routeNativeElement?.textContent, address: TestBed.inject(Location).path() }
  }

  it('should open every marketplace providers page for an SPV admin', async () => {
    expect(await open(new Set(['spv_admin']), '/app/home/marketplace-providers'))
      .toEqual({ page: 'providers', address: '/app/home/marketplace-providers' })
    expect(await open(new Set(['spv_admin']), '/app/home/marketplace-providers/configure-provider?id=p-1'))
      .toEqual({ page: 'configure provider', address: '/app/home/marketplace-providers/configure-provider?id=p-1' })
  })

  it('should show page not found for every marketplace providers page to anyone else, at the address they opened', async () => {
    const urls = [
      '/app/home/marketplace-providers',
      '/app/home/marketplace-providers/onboard-partner',
      '/app/home/marketplace-providers/configure-provider',
      '/app/home/marketplace-providers/configure-provider?id=p-1',
    ]
    for (const url of urls) {
      expect(await open(new Set(['mdo_admin']), url)).toEqual({ page: 'page not found', address: url })
      expect(loadMarketplace).not.toHaveBeenCalled()
    }
    expect(await open(null, urls[0])).toEqual({ page: 'page not found', address: urls[0] })
  })

  it('should leave the other home pages open to anyone', async () => {
    expect(await open(new Set(['mdo_admin']), '/app/home/directory')).toEqual({ page: 'directory', address: '/app/home/directory' })
  })
})
